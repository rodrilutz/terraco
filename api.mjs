import { rooms } from './public/rooms.js';
import {nicknameColor} from './public/colors.js';
import {maxBodyBytes, readLimitedJson, takeSlot, visitorSession} from './api-protection.mjs';

const roomIds = new Set(rooms.map(room => room.id));
function roomNameKey(name){
  return name.normalize('NFD').replace(/\p{M}/gu,'').trim().replace(/\s+/gu,' ').toLowerCase();
}
const permanentNames = new Set(rooms.map(room => roomNameKey(room.name)));
const emptyLifetime = 30 * 60 * 1000;
const activeWindow = 35000;
const roomCapacity = 30;
const ownerRoomLimit = 5;
const presenceLifetime = 2 * 60 * 1000;
const rodaFields = 'id, name, host, welcomed';
const messageLifetime = 2 * 60 * 60 * 1000;
const cleanupAfter = new WeakMap();
const reportReasons = new Set(['assédio ou ofensa','spam','outro']);
const quotaKeys=new WeakMap();
const rateLimits = new Map([
  ['read', {visitor:60}], ['poll', {visitor:60}], ['leave', {visitor:30}],
  ['send', {visitor:30, network:300}], ['create', {visitor:10, network:60}],
  ['report', {visitor:12, network:100}], ['other', {visitor:30}]
]);
async function creationNetwork(db,address){
  if(!address || !/^[a-fA-F0-9:.]+$/.test(address))return null;
  if(!address.includes(':') && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(address))return null;
  let ip;
  try{
    ip=new URL('http://'+(address.includes(':')?'['+address+']':address)).hostname;
  }catch{return null}
  const mapped=ip.match(/^\[::ffff:([0-9a-f]+):([0-9a-f]+)\]$/);
  if(mapped)ip=mapped.slice(1).flatMap(part=>{
    const n=parseInt(part,16);
    return [n>>8,n&255];
  }).join('.');
  let key=quotaKeys.get(db);
  if(!key){
    const {results:[{secret}]}=await db.prepare('SELECT secret FROM room_quota_secret WHERE id=1').bind().all();
    key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    quotaKeys.set(db,key);
  }
  const digest=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(ip));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}

async function roomAlias(room,guest) {
  const bytes=new TextEncoder().encode(room+'|'+guest);
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
}

export async function purgeExpiredMessages(db, now=Date.now()) {
  await db.prepare('DELETE FROM api_rate_windows WHERE expires<=?').bind(now).run();
  await db.prepare('DELETE FROM rodas WHERE expires<=?').bind(now).run();
  await db.prepare('DELETE FROM messages WHERE sent<=?').bind(now-messageLifetime).run();
  await db.prepare('DELETE FROM room_departures WHERE due<=?').bind(now).run();
  await db.prepare('DELETE FROM room_events WHERE sent<=?').bind(now-messageLifetime).run();
}

export async function api(request, db, clientAddress) {
  const url = new URL(request.url);
  const now = Date.now();
  const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
  const json = (value, status=200) => new Response(JSON.stringify(value), {status,headers});
  const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
  const run = (sql, ...args) => db.prepare(sql).bind(...args).run();
  const parts = url.pathname.split('/');
  const collection = url.pathname === '/api/rooms';
  const room = parts[3];
  const dynamic = /^roda-[a-f0-9-]{36}$/.test(room || '');
  const closed = () => json({error:'Essa roda já terminou. Que tal puxar outra?'},410);
  if (!collection && (parts.length !== 4 || parts[2] !== 'rooms' || (!dynamic && !roomIds.has(room)))) {
    return json({error:'Sala inexistente.'},404);
  }
  const tooLarge = () => json({error:'O pedido ultrapassa o limite de 8 KiB.'},413);
  if (Number(request.headers.get('Content-Length')) > maxBodyBytes) return tooLarge();
  const network = await creationNetwork(db,clientAddress);
  const networkKey = 'network:' + (network || 'unknown');
  const windowEnd = (Math.floor(now / 60000) + 1) * 60000;
  const throttled = () => {
    const seconds = Math.max(1, Math.ceil((windowEnd - Date.now()) / 1000));
    headers['Retry-After'] = String(seconds);
    return json({error:'Limite de pedidos atingido. Tente novamente em '+seconds+' s.'},429);
  };
  if (!await takeSlot(db, networkKey, 'all', 1200, windowEnd)) return throttled();

  let data;
  let operation = 'read';
  if (request.method !== 'GET') {
    if (request.method !== 'POST' || !request.headers.get('Content-Type')?.startsWith('application/json') ||
        (request.headers.has('Origin') && request.headers.get('Origin') !== url.origin)) {
      return json({error:'Requisição inválida.'},400);
    }
    const parsed = await readLimitedJson(request);
    if (parsed.status === 413) return tooLarge();
    data = parsed.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return json({error:'Dados inválidos.'},400);
    operation = data.action === 'reportMessage' ? 'report' : data.action;
    if (!rateLimits.has(operation)) operation = 'other';
  }
  const limit = rateLimits.get(operation);
  if (limit.network && !await takeSlot(db, networkKey, operation, limit.network, windowEnd)) return throttled();
  const {guest, cookie} = await visitorSession(request, db, Date.now());
  if (cookie) headers['Set-Cookie'] = cookie;
  if (!await takeSlot(db, 'guest:'+guest, operation, limit.visitor, windowEnd)) return throttled();
  // Also sweep on traffic in environments that have no scheduled trigger.
  if (now >= (cleanupAfter.get(db) || 0)) {
    cleanupAfter.set(db,now+60000);
    try { await purgeExpiredMessages(db,now) }
    catch(error) { cleanupAfter.delete(db); throw error }
  }
  if (dynamic && request.method === 'GET') {
    const [found] = await all('SELECT '+rodaFields+', (owner=?) AS mine FROM rodas WHERE id=? AND expires>?',guest,room,now);
    return found ? json(found) : closed();
  }
  if (collection && request.method==='GET') {
    const rows = await all('SELECT room, SUM(seen>?) AS active, COUNT(*) AS total FROM presence WHERE seen>? GROUP BY room',now-activeWindow,now-presenceLifetime);
    const counts = Object.fromEntries(rows.filter(row=>row.active).map(row=>[row.room,row.active]));
    const recent = Object.fromEntries(rows.filter(row=>row.total>row.active).map(row=>[row.room,row.total-row.active]));
    if (!url.searchParams.has('directory')) return json(counts);
    const rodas = await all('SELECT '+rodaFields+', (owner=?) AS mine FROM rodas WHERE expires>? ORDER BY rowid DESC',guest,now);
    const openRooms = new Set([...roomIds,...rodas.map(roda=>roda.id)]);
    const available = Object.keys(counts).filter(id=>counts[id]<roomCapacity && openRooms.has(id));
    let featured = [], recurring = false;
    if (available.length) {
      const activity = await all(`SELECT room, COUNT(*) AS days,
          SUM(MIN(visits,30) + MIN(messages,60)) AS activity
        FROM room_activity WHERE day BETWEEN ? AND ?
        GROUP BY room HAVING COUNT(*) >= 2 AND SUM(messages) > 0
        ORDER BY days DESC, activity DESC, room`,
        Math.floor(now/86400000)-6,Math.floor(now/86400000));
      const availableIds = new Set(available);
      featured = activity.map(row=>row.room).filter(id=>availableIds.has(id)).slice(0,3);
      recurring = featured.length>0;
      if (!recurring) featured = available.filter(id=>counts[id]>=2)
        .sort((a,b)=>counts[b]-counts[a] || a.localeCompare(b)).slice(0,3);
    }
    const [usage]=await all('SELECT COUNT(*) AS total FROM rodas WHERE creation_network=? AND expires>?',network,now);
    return json({counts,recent,rodas,capacity:roomCapacity,ownerRoomLimit,networkAtLimit:usage.total>=ownerRoomLimit,featured,recurring});
  }
  if(request.method!=='POST') return json({error:'Requisição inválida.'},400);
  const name = typeof data.nickname==='string' ? data.nickname.trim() : '';
  if (collection) {
    const topic = typeof data.name==='string' ? data.name.trim() : '';
    if (data.action!=='create' || !topic || topic.length>60) return json({error:'Dê à roda um nome de até 60 caracteres.'},400);
    if (name.length<2 || name.length>24) return json({error:'Use um apelido de 2 a 24 caracteres.'},400);
    const key=roomNameKey(topic);
    if (!key) return json({error:'Escolha um nome para a sala.'},400);
    const duplicate=()=>json({error:'Já existe uma sala com esse nome. Escolha outro.'},409);
    if (permanentNames.has(key)) return duplicate();
    if (!network) return json({error:'Não foi possível verificar sua conexão para criar a sala. Tente novamente mais tarde.'},503);
    await run('DELETE FROM rodas WHERE expires<=?',now);
    // Rooms created before name_key was added still reserve their name until closure.
    const legacy=await all('SELECT name FROM rodas WHERE name_key IS NULL');
    if (legacy.some(row=>roomNameKey(row.name)===key)) return duplicate();
    const id = 'roda-'+crypto.randomUUID();
    const [created] = await all(`INSERT INTO rodas (id,owner,name,name_key,host,expires,creation_network)
      SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM rodas WHERE owner=? AND expires>?) < ?
        AND (SELECT COUNT(*) FROM rodas WHERE creation_network=? AND expires>?) < ?
      ON CONFLICT(name_key) DO NOTHING RETURNING `+rodaFields,id,guest,topic,key,name,now+emptyLifetime,network,
      guest,now,ownerRoomLimit,network,now,ownerRoomLimit);
    if (created) return json(created,201);
    const [owned] = await all('SELECT COUNT(*) AS total FROM rodas WHERE owner=? AND expires>?',guest,now);
    if(owned.total>=ownerRoomLimit)return json({error:'Você já tem cinco rodas abertas. Quando uma delas expirar, poderá criar outra.'},409);
    const [usage]=await all('SELECT COUNT(*) AS total FROM rodas WHERE creation_network=? AND expires>?',network,now);
    if(usage.total>=ownerRoomLimit)return json({error:'Esta conexão já tem cinco rodas abertas. Aguarde uma delas expirar.'},409);
    return duplicate();
  }
  if(data.action==='close'){
    return json({error:'O fechamento manual está desativado.'},403);
  }
  if (!collection && data.action==='reportMessage') {
    if (!Number.isSafeInteger(data.messageId) || data.messageId<=0 || !reportReasons.has(data.reason))
      return json({error:'Escolha a mensagem e o motivo da denúncia.'},400);
    const reports=await all(`INSERT INTO message_reports(message_id,room,reporter,reason,reported)
      SELECT id,room,?,?,? FROM messages
      WHERE id=? AND room=? AND guest<>? AND sent>?
        AND EXISTS (SELECT 1 FROM presence WHERE guest=? AND room=? AND seen>?)
        AND (?=0 OR EXISTS (SELECT 1 FROM rodas WHERE id=? AND expires>?))
        AND NOT EXISTS (SELECT 1 FROM message_reviews WHERE message_id=messages.id)
      ON CONFLICT(message_id,reporter) DO UPDATE SET message_id=excluded.message_id
      RETURNING message_id`,await roomAlias(room,guest),data.reason,now,data.messageId,room,guest,now-messageLifetime,
      guest,room,now-presenceLifetime,Number(dynamic),room,now);
    return reports.length?json({}):json({error:'A mensagem não está disponível para denúncia.'},404);
  }
  if (dynamic && data.action==='report') {
    const reports = await all('INSERT INTO room_reports (room,name,guest,reported) SELECT id,name,?,? FROM rodas WHERE id=? AND expires>? ON CONFLICT(room,guest) DO UPDATE SET reported=excluded.reported RETURNING room',guest,now,room,now);
    return reports.length ? json({}) : closed();
  }
  if(data.action==='leave') {
    await run('DELETE FROM presence WHERE guest=? AND room=?',guest,room); return json({});
  }
  if(name.length<2 || name.length>24) return json({error:'Use um apelido de 2 a 24 caracteres.'},400);
  const body=typeof data.body==='string'?data.body.trim():'';
  if (data.action==='send' && (!body || body.length>600 || !/^[a-z0-9-]{12,64}$/i.test(data.nonce||''))) return json({error:'Escreva uma mensagem de até 600 caracteres.'},400);
  if (data.action!=='send' && data.action!=='poll') return json({error:'Ação desconhecida.'},400);
  // Check capacity and claim the seat in one write, including when a visitor changes rooms.
  const cutoff = now-activeWindow;
  const admitted = await all(`INSERT INTO presence (guest,room,nickname,color,seen)
    SELECT ?,?,?,?,?
    WHERE (?=0 OR EXISTS (SELECT 1 FROM rodas WHERE id=? AND expires>?))
      AND (EXISTS (SELECT 1 FROM presence WHERE guest=? AND room=? AND seen>?)
        OR (SELECT COUNT(*) FROM presence WHERE room=? AND seen>?) < ?)
    ON CONFLICT(guest) DO UPDATE SET room=excluded.room,
      nickname=CASE WHEN presence.room=excluded.room AND presence.seen>? THEN presence.nickname ELSE excluded.nickname END,
      color=CASE WHEN presence.room=excluded.room AND presence.seen>? AND ?=0 THEN presence.color ELSE excluded.color END,
      seen=excluded.seen
    RETURNING nickname`,
    guest,room,name,nicknameColor(data.color),now,Number(dynamic),room,now,guest,room,cutoff,room,cutoff,roomCapacity,cutoff,cutoff,
    Number(data.action==='poll' && data.confirmColor===true));
  if (!admitted.length) {
    if (dynamic && !(await all('SELECT id FROM rodas WHERE id=? AND expires>?',room,now)).length) return closed();
    return json({error:'Sala lotada. Tente novamente quando houver uma vaga.'},409);
  }
  const aliases=new Map();
  function authorOf(sender){
    if(!aliases.has(sender))aliases.set(sender,roomAlias(room,sender));
    return aliases.get(sender);
  }
  const people=await all('SELECT guest,nickname,color,(seen<=?) AS recent,(guest=?) AS mine FROM presence WHERE room=? AND seen>? ORDER BY nickname,guest',cutoff,guest,room,now-presenceLifetime);
  const participants=await Promise.all(people.map(async({guest:sender,...person})=>({...person,id:await authorOf(sender)})));
  let inserted=[];
  if(data.action==='send'){
    // An expired row can still hold this receipt until the next scheduled sweep.
    await run('DELETE FROM messages WHERE guest=? AND nonce=? AND sent<=?',guest,data.nonce,now-messageLifetime);
  }
  if(data.action==='send' && data.recipient!=null){
    const index=participants.findIndex(p=>!p.mine && !p.recent && p.id===data.recipient);
    if(index>=0)inserted=await all(`INSERT INTO messages(room,guest,nickname,body,sent,nonce,recipient,recipient_name,recipient_color)
      SELECT ?,?,?,?,?,?,guest,nickname,color FROM presence WHERE guest=? AND room=? AND seen>?
      ON CONFLICT(guest,nonce) DO NOTHING RETURNING id`,room,guest,admitted[0].nickname,body,now,data.nonce,people[index].guest,room,cutoff);
  }else if(data.action==='send') {
    inserted=await all('INSERT INTO messages (room, guest, nickname, body, sent, nonce) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(guest, nonce) DO NOTHING RETURNING id',room,guest,admitted[0].nickname,body,now,data.nonce);
  }
  if(data.action==='send' && !inserted.length){
    const existing=await all('SELECT id FROM messages WHERE guest=? AND room=? AND nonce=? AND sent>?',guest,room,data.nonce,now-messageLifetime);
    if(!existing.length)return json({error:data.recipient?'Essa pessoa saiu da sala. Escolha outro nome ou remova o destinatário.':'Não foi possível confirmar este envio.'},422);
  }
  const historySince=Date.now()-messageLifetime;
  const select="SELECT id,guest,nickname,body,sent,recipient_name AS recipientName,recipient_color AS recipientColor,(recipient=?) AS forMe,(guest=?) AS mine, CASE WHEN guest=? THEN nonce END AS receipt FROM messages WHERE room=? AND sent>? AND body<>''";
  const after=Number(data.after)||0;
  const bounds=[guest,guest,guest,room,historySince];
  const rows=after>0 ? await all(select+' AND id>? ORDER BY id LIMIT 100',...bounds,after) : (await all(select+' ORDER BY id DESC LIMIT 60',...bounds)).reverse();
  const messages=await Promise.all(rows.map(async({guest:sender,...message})=>({...message,author:await authorOf(sender)})));
  await run('DELETE FROM room_departures WHERE room=? AND due<=?',room,now);
  const eventQuery='SELECT id,kind,nickname,sent FROM room_events WHERE room=? AND sent>?';
  const events=data.afterEvent>0 && Number.isSafeInteger(data.afterEvent)
    ? await all(eventQuery+' AND id>? ORDER BY id LIMIT 100',room,historySince,data.afterEvent)
    : (await all(eventQuery+' ORDER BY id DESC LIMIT 60',room,historySince)).reverse();
  const removed=await all(`SELECT DISTINCT r.message_id FROM message_reports r
    JOIN message_reviews v ON v.message_id=r.message_id
    WHERE r.room=? AND v.decision='remover' AND v.reviewed>?`,room,historySince);
  return json({messages,events,sendReceipt:data.action==='send'?data.nonce:undefined,removed:removed.map(row=>row.message_id),historySince,people:participants.filter(row=>!row.recent).map(row=>row.nickname),participants});
}
