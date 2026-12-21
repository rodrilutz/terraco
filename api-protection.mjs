const sessionKeys = new WeakMap();
const quotaKeys = new WeakMap();
const newSessionLimit = 60;
const encoder = new TextEncoder();
const sessionLifetime = 30 * 24 * 60 * 60;
const cookiePattern = /^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\.(\d{10})\.([a-f0-9]{64})$/;
export const maxBodyBytes = 8192;

// Secrets live in single-row tables; each database handle imports its key once.
async function hmacKey(cache, db, table, usages) {
  let key = cache.get(db);
  if (!key) {
    const {results: [row]} = await db.prepare('SELECT secret FROM ' + table + ' WHERE id=1').bind().all();
    key = await crypto.subtle.importKey('raw', encoder.encode(row.secret), {name:'HMAC', hash:'SHA-256'}, false, usages);
    cache.set(db, key);
  }
  return key;
}

const sessionKey = db => hmacKey(sessionKeys, db, 'session_signing_key', ['sign', 'verify']);

export async function visitorSession(request, db, now) {
  const cookie = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)terraco=([^;]*)/)?.[1];
  const parts = cookiePattern.exec(cookie || '');
  const seconds = Math.floor(now / 1000);
  const key = await sessionKey(db);
  if (parts && Number(parts[2]) > seconds && Number(parts[2]) <= seconds + sessionLifetime) {
    const signature = Uint8Array.from(parts[3].match(/../g), pair => parseInt(pair, 16));
    if (await crypto.subtle.verify('HMAC', key, signature, encoder.encode(parts[1] + '.' + parts[2]))) {
      return {guest: parts[1]};
    }
  }
  const guest = crypto.randomUUID();
  const payload = guest + '.' + (seconds + sessionLifetime);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  const hex = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('');
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return {guest, cookie: 'terraco=' + payload + '.' + hex + '; Path=/; Max-Age=' + sessionLifetime + '; HttpOnly; SameSite=Strict' + secure};
}

// Each admission is a single conditional write shared by all server instances.
export async function takeSlot(db, subject, operation, limit, expires) {
  const {results} = await db.prepare(`
    INSERT INTO api_rate_windows(subject,operation,hits,expires) VALUES (?,?,1,?)
    ON CONFLICT(subject,operation) DO UPDATE SET
      hits=CASE WHEN expires < excluded.expires THEN 1 ELSE hits+1 END,
      expires=excluded.expires
    WHERE expires < excluded.expires OR (expires=excluded.expires AND hits < ?)
    RETURNING hits`).bind(subject, operation, expires, limit).all();
  return results.length > 0;
}

export async function readLimitedJson(request) {
  const reader = request.body?.getReader();
  if (!reader) return {status:400};
  const decoder = new TextDecoder();
  let text = '', bytes = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBodyBytes) {
        void reader.cancel().catch(() => {});
        return {status:413};
      }
      text += decoder.decode(value, {stream:true});
    }
    return {data: JSON.parse(text + decoder.decode())};
  } catch {
    return {status:400};
  } finally {
    reader.releaseLock();
  }
}

export function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
}

const rateLimits = new Map([
  ['read', {visitor:60, network:600}],
  ['poll', {visitor:60, network:600}],
  ['leave', {visitor:30, network:300}],
  ['send', {visitor:30, network:300}],
  ['create', {visitor:10, network:60}],
  ['report', {visitor:12, network:100}],
  ['other', {visitor:30, network:120}]
]);

async function creationNetwork(db, address) {
  const clean = typeof address === 'string' && address.includes(':') ? address.replace(/%[0-9a-zA-Z_.-]+$/, '') : address;
  if (!clean || !/^[a-fA-F0-9:.]+$/.test(clean)) return null;
  if (!clean.includes(':') && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(clean)) return null;
  let ip;
  try {
    ip = new URL('http://' + (clean.includes(':') ? '[' + clean + ']' : clean)).hostname;
  } catch {
    return null;
  }
  const mapped = ip.match(/^\[::ffff:([0-9a-f]+):([0-9a-f]+)\]$/);
  if (mapped) {
    ip = mapped.slice(1).flatMap(part => {
      const n = parseInt(part, 16);
      return [n >> 8, n & 255];
    }).join('.');
  } else if (ip.startsWith('[')) {
    const [head, tail] = ip.slice(1, -1).split('::');
    const left = head ? head.split(':') : [];
    const right = tail !== undefined ? (tail ? tail.split(':') : []) : [];
    const groups = tail !== undefined ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left;
    ip = groups.slice(0, 4).map(part => parseInt(part, 16).toString(16)).join(':') + '::/64';
  }
  const key = await hmacKey(quotaKeys, db, 'room_quota_secret', ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(ip)));
}

export async function admitRequest(request, url, db, clientAddress, now, headers, json) {
  const tooLarge = () => json({error:'O pedido ultrapassa o limite de 8 KiB.'}, 413);
  if (Number(request.headers.get('Content-Length')) > maxBodyBytes) return {response:tooLarge()};

  const network = await creationNetwork(db, clientAddress);
  const networkKey = 'network:' + (network || 'unknown');
  const windowEnd = (Math.floor(now / 60000) + 1) * 60000;
  const throttled = () => {
    const seconds = Math.max(1, Math.ceil((windowEnd - now) / 1000));
    headers['Retry-After'] = String(seconds);
    return json({error:'Limite de pedidos atingido. Tente novamente em ' + seconds + ' s.'}, 429);
  };
  if (!await takeSlot(db, networkKey, 'all', 1200, windowEnd)) return {response:throttled()};

  let data;
  let operation = 'read';
  if (request.method !== 'GET') {
    const fetchSite = request.headers.get('Sec-Fetch-Site');
    if (request.method !== 'POST' || !request.headers.get('Content-Type')?.startsWith('application/json') ||
        (request.headers.has('Origin') && request.headers.get('Origin') !== url.origin) ||
        (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none')) {
      return {response:json({error:'Requisição inválida.'}, 400)};
    }
    const parsed = await readLimitedJson(request);
    if (parsed.status === 413) return {response:tooLarge()};
    data = parsed.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return {response:json({error:'Dados inválidos.'}, 400)};
    }
    operation = data.action === 'reportMessage' ? 'report' : data.action;
    if (!rateLimits.has(operation)) operation = 'other';
  }

  const limit = rateLimits.get(operation);
  if (limit.network && !await takeSlot(db, networkKey, operation, limit.network, windowEnd)) {
    return {response:throttled()};
  }
  const {guest, cookie} = await visitorSession(request, db, now);
  if (cookie && !await takeSlot(db, networkKey, 'session', newSessionLimit, windowEnd)) {
    return {response:throttled()};
  }
  if (cookie) headers['Set-Cookie'] = cookie;
  if (!await takeSlot(db, 'guest:' + guest, operation, limit.visitor, windowEnd)) {
    return {response:throttled()};
  }
  return {guest, network, data};
}
