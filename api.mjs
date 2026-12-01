import { rooms } from './public/rooms.js';

const roomIds = new Set(rooms.map(room => room.id));
export async function api(request, db) {
  const url = new URL(request.url);
  const now = Date.now();
  const existing = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)terraco=([a-f0-9-]{36})(?:;|$)/)?.[1];
  const guest = existing || crypto.randomUUID();
  const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
  if (!existing) headers['Set-Cookie'] = 'terraco='+guest+'; Path=/; Max-Age=2592000; HttpOnly; SameSite=Strict'+(url.protocol==='https:'?'; Secure':'');
  const json = (value, status=200) => new Response(JSON.stringify(value), {status,headers});
  const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
  const run = (sql, ...args) => db.prepare(sql).bind(...args).run();
  const parts = url.pathname.split('/');
  if (url.pathname==='/api/rooms' && request.method==='GET') {
    const rows = await all('SELECT room, COUNT(*) AS count FROM presence WHERE seen > ? GROUP BY room',now-35000);
    return json(Object.fromEntries(rows.map(row=>[row.room,row.count])));
  }
  const room = parts[3];
  if(parts.length!==4 || parts[2]!=='rooms' || !roomIds.has(room)) return json({error:'Sala inexistente.'},404);
  if(request.method!=='POST' || !request.headers.get('Content-Type')?.startsWith('application/json') || (request.headers.has('Origin') && request.headers.get('Origin')!==url.origin)) return json({error:'Requisição inválida.'},400);
  const data = await request.json().catch(()=>null);
  if(!data || typeof data!=='object') return json({error:'Dados inválidos.'},400);
  if(data.action==='leave') {
    await run('DELETE FROM presence WHERE guest=? AND room=?',guest,room); return json({});
  }
  const name = typeof data.nickname==='string' ? data.nickname.trim() : '';
  if(name.length<2 || name.length>24) return json({error:'Use um apelido de 2 a 24 caracteres.'},400);
  if(data.action==='send') {
    const body=typeof data.body==='string'?data.body.trim():'';
    if(!body || body.length>600 || !/^[a-z0-9-]{12,64}$/i.test(data.nonce||'')) return json({error:'Escreva uma mensagem de até 600 caracteres.'},400);
    await run('INSERT INTO messages (room, guest, nickname, body, sent, nonce) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(guest, nonce) DO NOTHING',room,guest,name,body,now,data.nonce);
  } else if(data.action!=='poll') return json({error:'Ação desconhecida.'},400);
  await run('INSERT INTO presence (guest,room,nickname,seen) VALUES (?,?,?,?) ON CONFLICT(guest) DO UPDATE SET room=excluded.room,nickname=excluded.nickname,seen=excluded.seen',guest,room,name,now);
  const select='SELECT id,nickname,body,sent,(guest=?) AS mine FROM messages WHERE room=?';
  const after=Number(data.after)||0;
  const messages=after>0 ? await all(select+' AND id>? ORDER BY id LIMIT 100',guest,room,after) : (await all(select+' ORDER BY id DESC LIMIT 60',guest,room)).reverse();
  const people=await all('SELECT nickname FROM presence WHERE room=? AND seen>? ORDER BY nickname',room,now-35000);
  return json({messages,people:people.map(row=>row.nickname)});
}
