const sessionKeys = new WeakMap();
const encoder = new TextEncoder();
const sessionLifetime = 30 * 24 * 60 * 60;
const cookiePattern = /^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\.(\d{10})\.([a-f0-9]{64})$/;
export const maxBodyBytes = 8192;

async function sessionKey(db) {
  let key = sessionKeys.get(db);
  if (!key) {
    const {results: [row]} = await db.prepare('SELECT secret FROM session_signing_key WHERE id=1').bind().all();
    key = await crypto.subtle.importKey('raw', encoder.encode(row.secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign','verify']);
    sessionKeys.set(db, key);
  }
  return key;
}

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
