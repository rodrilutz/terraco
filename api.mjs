import {rooms, roomNameKey} from './public/rooms.js';
import {nicknameColor} from './public/colors.js';
import {admitRequest, toHex} from './api-protection.mjs';

const roomIds = new Set(rooms.map(room => room.id));
const permanentNames = new Set(rooms.map(room => roomNameKey(room.name)));

// Shared time invariants: changing activeWindow (35s), emptyLifetime (30m) or messageLifetime (2h)
// requires a matching SQL migration for triggers/views in drizzle/0002, 0003, 0004 and 0007.
const emptyLifetime = 30 * 60 * 1000;
const activeWindow = 35000;
const presenceLifetime = 2 * 60 * 1000;
const messageLifetime = 2 * 60 * 60 * 1000;
const reportLifetime = 30 * 24 * 60 * 60 * 1000;

const roomCapacity = 30;
const ownerRoomLimit = 5;
const rodaFields = 'id, name, host, welcomed';
const reportReasons = new Set(['assédio ou ofensa', 'spam', 'outro']);
const unsafeName = /[\p{Cc}\p{Cf}]/u;
const unsafeBody = /\p{Cc}/u; // Cf stays allowed: emoji sequences rely on zero-width joiners.
const roomAliasPattern = /^[0-9a-f]{64}$/;

const cleanName = value => {
  const text = typeof value === 'string' ? value.trim() : '';
  return unsafeName.test(text) ? '' : text;
};
const parseCursor = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
const cleanupAfter = new WeakMap();

async function roomAlias(room, guest) {
  const bytes = new TextEncoder().encode(room + '|' + guest);
  return toHex(await crypto.subtle.digest('SHA-256', bytes));
}

// Order matters: departures must be recorded before stale presence is deleted.
export async function purgeExpiredMessages(db, now = Date.now()) {
  const sweep = (table, column, cutoff) => db.prepare('DELETE FROM ' + table + ' WHERE ' + column + '<=?').bind(cutoff);
  await db.batch([
    sweep('api_rate_windows', 'expires', now),
    sweep('rodas', 'expires', now),
    sweep('messages', 'sent', now - messageLifetime),
    sweep('room_departures', 'due', now),
    sweep('presence', 'seen', now - presenceLifetime),
    sweep('room_events', 'sent', now - messageLifetime),
    sweep('room_reports', 'reported', now - reportLifetime),
    sweep('room_reviews', 'reviewed', now - reportLifetime),
    sweep('message_reports', 'reported', now - reportLifetime),
    sweep('message_reviews', 'reviewed', now - reportLifetime)
  ]);
}

// Leaving is computed from the injected clock instead of SQLite triggers reading the wall clock.
async function leaveRoom(db, guest, room, dynamic, now) {
  const here = 'EXISTS (SELECT 1 FROM presence WHERE guest=? AND room=?)';
  const statements = [
    db.prepare('UPDATE room_departures SET due=MIN(due, MAX((SELECT seen FROM presence WHERE guest=? AND room=?), ?)) WHERE guest=? AND room=? AND ' + here)
      .bind(guest, room, now, guest, room, guest, room),
    db.prepare('DELETE FROM room_departures WHERE guest=? AND room=? AND ' + here).bind(guest, room, guest, room)
  ];
  if (dynamic) {
    statements.push(db.prepare(`UPDATE rodas SET expires=? + MAX(?, COALESCE((SELECT MAX(seen)+? FROM presence WHERE room=? AND guest<>?), 0))
      WHERE id=? AND EXISTS (SELECT 1 FROM presence WHERE guest=? AND room=? AND seen+?>?)`)
      .bind(emptyLifetime, now, activeWindow, room, guest, room, guest, room, activeWindow, now));
  }
  statements.push(db.prepare('DELETE FROM presence WHERE guest=? AND room=?').bind(guest, room));
  await db.batch(statements);
}

function parseRoute(pathname) {
  if (pathname === '/api/rooms') return {collection:true, room:null, dynamic:false};
  const parts = pathname.split('/');
  const room = parts[3];
  const dynamic = /^roda-[a-f0-9-]{36}$/.test(room || '');
  if (parts.length !== 4 || parts[2] !== 'rooms' || (!dynamic && !roomIds.has(room))) return null;
  return {collection:false, room, dynamic};
}

async function getDirectory(url, all, guest, network, now, json) {
  const rows = await all(
    'SELECT room, SUM(seen>?) AS active, COUNT(*) AS total FROM presence WHERE seen>? GROUP BY room',
    now - activeWindow, now - presenceLifetime
  );
  const counts = Object.fromEntries(rows.filter(row => row.active).map(row => [row.room, row.active]));
  const recent = Object.fromEntries(rows.filter(row => row.total > row.active).map(row => [row.room, row.total - row.active]));
  if (!url.searchParams.has('directory')) return json(counts);

  const rodas = await all('SELECT ' + rodaFields + ', (owner=?) AS mine FROM rodas WHERE expires>? ORDER BY rowid DESC', guest, now);
  const openRooms = new Set([...roomIds, ...rodas.map(roda => roda.id)]);
  const available = Object.keys(counts).filter(id => counts[id] < roomCapacity && openRooms.has(id));
  let featured = [], recurring = false;
  if (available.length) {
    const today = Math.floor(now / 86400000);
    const activity = await all(`SELECT room, COUNT(*) AS days,
        SUM(MIN(visits,30) + MIN(messages,60)) AS activity
      FROM room_activity WHERE day BETWEEN ? AND ?
      GROUP BY room HAVING COUNT(*) >= 2 AND SUM(messages) > 0
      ORDER BY days DESC, activity DESC, room`, today - 6, today);
    const availableIds = new Set(available);
    featured = activity.map(row => row.room).filter(id => availableIds.has(id)).slice(0, 3);
    recurring = featured.length > 0;
    if (!recurring) {
      featured = available.filter(id => counts[id] >= 2)
        .sort((a, b) => counts[b] - counts[a] || a.localeCompare(b)).slice(0, 3);
    }
  }
  const [usage] = await all('SELECT COUNT(*) AS total FROM rodas WHERE creation_network=? AND expires>?', network, now);
  return json({
    counts, recent, rodas, capacity:roomCapacity, ownerRoomLimit,
    networkAtLimit:usage.total >= ownerRoomLimit, featured, recurring
  });
}

async function createRoda(data, nickname, {all, run, json}, guest, network, now) {
  const topic = cleanName(data.name);
  if (data.action !== 'create' || !topic || topic.length > 60) {
    return json({error:'Dê à roda um nome de até 60 caracteres.'}, 400);
  }
  if (nickname.length < 2 || nickname.length > 24) {
    return json({error:'Use um apelido de 2 a 24 caracteres.'}, 400);
  }
  const key = roomNameKey(topic);
  if (!key) return json({error:'Escolha um nome para a sala.'}, 400);
  const duplicate = () => json({error:'Já existe uma sala com esse nome. Escolha outro.'}, 409);
  if (permanentNames.has(key)) return duplicate();
  if (!network) {
    return json({error:'Não foi possível verificar sua conexão para criar a sala. Tente novamente mais tarde.'}, 503);
  }
  await run('DELETE FROM rodas WHERE expires<=?', now);
  // Rooms created before name_key was added still reserve their name until closure.
  const legacy = await all('SELECT name FROM rodas WHERE name_key IS NULL');
  if (legacy.some(row => roomNameKey(row.name) === key)) return duplicate();

  const id = 'roda-' + crypto.randomUUID();
  const [created] = await all(`
    WITH input(id, owner, name, name_key, host, expires, network, now, quota)
      AS (SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?)
    INSERT INTO rodas (id, owner, name, name_key, host, expires, creation_network)
    SELECT id, owner, name, name_key, host, expires, network FROM input
    WHERE (SELECT COUNT(*) FROM rodas WHERE owner = input.owner AND expires > input.now) < input.quota
      AND (SELECT COUNT(*) FROM rodas WHERE creation_network = input.network AND expires > input.now) < input.quota
    ON CONFLICT(name_key) DO NOTHING RETURNING ` + rodaFields,
    id, guest, topic, key, nickname, now + emptyLifetime, network, now, ownerRoomLimit
  );
  if (created) return json(created, 201);

  const [owned] = await all('SELECT COUNT(*) AS total FROM rodas WHERE owner=? AND expires>?', guest, now);
  if (owned.total >= ownerRoomLimit) {
    return json({error:'Você já tem cinco rodas abertas. Quando uma delas expirar, poderá criar outra.'}, 409);
  }
  const [usage] = await all('SELECT COUNT(*) AS total FROM rodas WHERE creation_network=? AND expires>?', network, now);
  if (usage.total >= ownerRoomLimit) {
    return json({error:'Esta conexão já tem cinco rodas abertas. Aguarde uma delas expirar.'}, 409);
  }
  return duplicate();
}

async function reportMessage(data, room, dynamic, {all, json}, guest, now) {
  if (!Number.isSafeInteger(data.messageId) || data.messageId <= 0 || !reportReasons.has(data.reason)) {
    return json({error:'Escolha a mensagem e o motivo da denúncia.'}, 400);
  }
  const reporter = await roomAlias(room, guest);
  const reports = await all(`
    WITH input(reporter, reason, now, message_id, room, guest, msg_cutoff, presence_cutoff, is_dynamic)
      AS (SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?)
    INSERT INTO message_reports(message_id, room, reporter, reason, reported)
    SELECT m.id, m.room, input.reporter, input.reason, input.now
    FROM messages m, input
    WHERE m.id = input.message_id AND m.room = input.room AND m.guest <> input.guest AND m.sent > input.msg_cutoff
      AND EXISTS (SELECT 1 FROM presence WHERE guest = input.guest AND room = input.room AND seen > input.presence_cutoff)
      AND (input.is_dynamic = 0 OR EXISTS (SELECT 1 FROM rodas WHERE id = input.room AND expires > input.now))
      AND NOT EXISTS (SELECT 1 FROM message_reviews WHERE message_id = m.id)
    ON CONFLICT(message_id, reporter) DO UPDATE SET message_id = excluded.message_id
    RETURNING message_id`,
    reporter, data.reason, now, data.messageId, room, guest,
    now - messageLifetime, now - presenceLifetime, Number(dynamic)
  );
  return reports.length ? json({}) : json({error:'A mensagem não está disponível para denúncia.'}, 404);
}

async function syncRoom(data, nickname, room, dynamic, {all, run, json, closed}, guest, now) {
  if (nickname.length < 2 || nickname.length > 24) {
    return json({error:'Use um apelido de 2 a 24 caracteres.'}, 400);
  }
  const body = typeof data.body === 'string' ? data.body.trim() : '';
  if (data.action === 'send' && (!body || body.length > 600 || unsafeBody.test(body) || !/^[a-z0-9-]{12,64}$/i.test(data.nonce || ''))) {
    return json({error:'Escreva uma mensagem de até 600 caracteres.'}, 400);
  }
  if (data.recipient != null && !(typeof data.recipient === 'string' && roomAliasPattern.test(data.recipient))) {
    return json({error:'Destinatário inválido.'}, 400);
  }
  if (data.action !== 'send' && data.action !== 'poll') {
    return json({error:'Ação desconhecida.'}, 400);
  }

  // Check capacity and claim the seat in one write, including when a visitor changes rooms.
  const cutoff = now - activeWindow;
  const heartbeatOnly = Number(data.action === 'poll' && data.heartbeat === true);
  const confirmColor = Number(data.action === 'poll' && data.confirmColor === true);
  const admitted = await all(`
    WITH input(guest, room, nickname, color, now, is_dynamic, heartbeat_only, cutoff, capacity, confirm_color)
      AS (SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    INSERT INTO presence (guest, room, nickname, color, seen)
    SELECT guest, room, nickname, color, now FROM input
    WHERE (is_dynamic = 0 OR EXISTS (SELECT 1 FROM rodas WHERE id = input.room AND expires > input.now))
      AND (heartbeat_only = 0 OR NOT EXISTS (SELECT 1 FROM presence WHERE guest = input.guest AND room <> input.room AND seen > input.cutoff))
      AND (EXISTS (SELECT 1 FROM presence WHERE guest = input.guest AND room = input.room AND seen > input.cutoff)
        OR (SELECT COUNT(*) FROM presence WHERE room = input.room AND seen > input.cutoff) < input.capacity)
    ON CONFLICT(guest) DO UPDATE SET room = excluded.room,
      nickname = CASE WHEN presence.room = excluded.room AND presence.seen > (SELECT cutoff FROM input) THEN presence.nickname ELSE excluded.nickname END,
      color = CASE WHEN presence.room = excluded.room AND presence.seen > (SELECT cutoff FROM input) AND (SELECT confirm_color FROM input) = 0 THEN presence.color ELSE excluded.color END,
      seen = excluded.seen
    RETURNING nickname`,
    guest, room, nickname, nicknameColor(data.color), now,
    Number(dynamic), heartbeatOnly, cutoff, roomCapacity, confirmColor
  );
  if (!admitted.length) {
    if (dynamic && !(await all('SELECT id FROM rodas WHERE id=? AND expires>?', room, now)).length) return closed();
    if (heartbeatOnly && (await all('SELECT 1 FROM presence WHERE guest=? AND room<>? AND seen>?', guest, room, cutoff)).length) {
      return json({error:'Você entrou em outra sala em outra aba.'}, 409);
    }
    return json({error:'Sala lotada. Tente novamente quando houver uma vaga.'}, 409);
  }

  const aliases = new Map();
  const authorOf = sender => {
    if (!aliases.has(sender)) aliases.set(sender, roomAlias(room, sender));
    return aliases.get(sender);
  };
  const people = await all(
    'SELECT guest,nickname,color,(seen<=?) AS recent,(guest=?) AS mine FROM presence WHERE room=? AND seen>? ORDER BY nickname,guest',
    cutoff, guest, room, now - presenceLifetime
  );
  const participants = await Promise.all(people.map(async ({guest:sender, ...person}) => ({...person, id:await authorOf(sender)})));

  if (data.action === 'send') {
    // An expired row can still hold this receipt until the next scheduled sweep.
    await run('DELETE FROM messages WHERE guest=? AND nonce=? AND sent<=?', guest, data.nonce, now - messageLifetime);
    let inserted = [];
    if (data.recipient != null) {
      const index = participants.findIndex(p => !p.mine && !p.recent && p.id === data.recipient);
      if (index >= 0) {
        inserted = await all(`
          INSERT INTO messages(room,guest,nickname,body,sent,nonce,recipient,recipient_name,recipient_color)
          SELECT ?,?,?,?,?,?,guest,nickname,color FROM presence WHERE guest=? AND room=? AND seen>?
          ON CONFLICT(guest,nonce) DO NOTHING RETURNING id`,
          room, guest, admitted[0].nickname, body, now, data.nonce, people[index].guest, room, cutoff
        );
      }
    } else {
      inserted = await all(
        'INSERT INTO messages (room, guest, nickname, body, sent, nonce) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(guest, nonce) DO NOTHING RETURNING id',
        room, guest, admitted[0].nickname, body, now, data.nonce
      );
    }
    if (!inserted.length) {
      const existing = await all(
        'SELECT id FROM messages WHERE guest=? AND room=? AND nonce=? AND sent>?',
        guest, room, data.nonce, now - messageLifetime
      );
      if (!existing.length) {
        return json({
          error:data.recipient
            ? 'Essa pessoa saiu da sala. Escolha outro nome ou remova o destinatário.'
            : 'Não foi possível confirmar este envio.'
        }, 422);
      }
    }
  }

  const historySince = now - messageLifetime;
  const select = "SELECT id,guest,nickname,body,sent,recipient_name AS recipientName,recipient_color AS recipientColor,(recipient=?) AS forMe,(guest=?) AS mine, CASE WHEN guest=? THEN nonce END AS receipt FROM messages WHERE room=? AND sent>? AND body<>''";
  const after = parseCursor(data.after);
  const bounds = [guest, guest, guest, room, historySince];
  const rows = after > 0
    ? await all(select + ' AND id>? ORDER BY id LIMIT 100', ...bounds, after)
    : (await all(select + ' ORDER BY id DESC LIMIT 60', ...bounds)).reverse();
  const messages = await Promise.all(rows.map(async ({guest:sender, ...message}) => ({...message, author:await authorOf(sender)})));

  await run('DELETE FROM room_departures WHERE room=? AND due<=?', room, now);
  const eventQuery = 'SELECT id,kind,nickname,sent FROM room_events WHERE room=? AND sent>?';
  const events = parseCursor(data.afterEvent) > 0
    ? await all(eventQuery + ' AND id>? ORDER BY id LIMIT 100', room, historySince, data.afterEvent)
    : (await all(eventQuery + ' ORDER BY id DESC LIMIT 60', room, historySince)).reverse();
  const removed = await all(`SELECT DISTINCT r.message_id FROM message_reports r
    JOIN message_reviews v ON v.message_id=r.message_id
    WHERE r.room=? AND v.decision='remover' AND v.reviewed>?`, room, historySince);

  return json({
    messages,
    events,
    sendReceipt:data.action === 'send' ? data.nonce : undefined,
    removed:removed.map(row => row.message_id),
    historySince,
    participants
  });
}

export async function api(request, db, clientAddress, now = Date.now()) {
  const url = new URL(request.url);
  const headers = {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'};
  const json = (value, status = 200) => new Response(JSON.stringify(value), {status, headers});
  const route = parseRoute(url.pathname);
  if (!route) return json({error:'Sala inexistente.'}, 404);

  const admitted = await admitRequest(request, url, db, clientAddress, now, headers, json);
  if (admitted.response) return admitted.response;
  const {guest, network, data} = admitted;

  // Also sweep on traffic in environments that have no scheduled trigger.
  if (now >= (cleanupAfter.get(db) || 0)) {
    cleanupAfter.set(db, now + 60000);
    try { await purgeExpiredMessages(db, now); }
    catch (error) { cleanupAfter.delete(db); throw error; }
  }

  const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
  const run = (sql, ...args) => db.prepare(sql).bind(...args).run();
  const closed = () => json({error:'Essa roda já terminou. Que tal puxar outra?'}, 410);
  const {collection, room, dynamic} = route;

  if (dynamic && request.method === 'GET') {
    const [found] = await all('SELECT ' + rodaFields + ', (owner=?) AS mine FROM rodas WHERE id=? AND expires>?', guest, room, now);
    return found ? json(found) : closed();
  }
  if (collection && request.method === 'GET') {
    return getDirectory(url, all, guest, network, now, json);
  }
  if (request.method !== 'POST') return json({error:'Requisição inválida.'}, 400);

  const nickname = cleanName(data.nickname);
  const ctx = {all, run, json, closed};
  if (collection) return createRoda(data, nickname, ctx, guest, network, now);
  if (data.action === 'close') return json({error:'O fechamento manual está desativado.'}, 403);
  if (data.action === 'reportMessage') return reportMessage(data, room, dynamic, ctx, guest, now);
  if (dynamic && data.action === 'report') {
    const reports = await all(
      'INSERT INTO room_reports (room,name,guest,reported) SELECT id,name,?,? FROM rodas WHERE id=? AND expires>? ON CONFLICT(room,guest) DO UPDATE SET reported=excluded.reported RETURNING room',
      guest, now, room, now
    );
    return reports.length ? json({}) : closed();
  }
  if (data.action === 'leave') {
    await leaveRoom(db, guest, room, dynamic, now);
    return json({});
  }
  return syncRoom(data, nickname, room, dynamic, ctx, guest, now);
}
