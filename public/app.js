import {rooms, roomNameKey, directoryRenderSignature} from './rooms.js';
import {nicknameColors, nicknameColor, applyNicknameColor} from './colors.js';
import {deliverDraft, editDraft, renderSendControls} from './message-delivery.js';
import {requestJson} from './room-api.js';
import {createRoomSession, reconcileTimeline, compareTimelineEntries, createDraftStore, createSyncGate} from './room-session.js';
import {initModeration} from './moderation.js';
import {initParticipants} from './participants.js';
import {initLobbyView, topicIdeas} from './lobby-view.js';
import {initDialogs} from './dialogs.js';
import {tile, hero} from './art.js';
import {initRoomBackdrop} from './room-backdrop.js';

const $ = id => document.getElementById(id);
const elem = (tag, txt, cls) => { const el = document.createElement(tag); if (txt != null) el.textContent = txt; if (cls) el.className = cls; return el; };
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const favPage = () => location.hash === '#favoritas';

const paths = {
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H5m6-6-6 6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>',
  user: '<circle cx="12" cy="8" r="3.6"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2m0-15a3 3 0 0 1 0 6m3 3q3 1 3 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4 1.4-1.4"/>'
};
function icon(name) {
  const el = document.createElement('i');
  el.innerHTML = '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
  return el.firstChild;
}
for (const el of document.querySelectorAll('[data-icon]')) el.replaceWith(icon(el.dataset.icon));
hero($('heroArt'));
const roomBackdrop = initRoomBackdrop($('roomBackdrop'));
roomBackdrop.setActive(true);

const currentTheme = () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
function applyTheme(theme, {persist = false} = {}) {
  const dark = theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#12131a' : '#faf9f7');
  const toggle = $('themeToggle');
  toggle.setAttribute('aria-pressed', String(dark));
  toggle.setAttribute('aria-label', dark ? 'Ativar modo claro' : 'Ativar modo escuro');
  toggle.title = dark ? 'Modo claro' : 'Modo escuro';
  toggle.replaceChildren(icon(dark ? 'sun' : 'moon'));
  if (persist) {
    try { localStorage.setItem('terraco.theme', dark ? 'dark' : 'light'); } catch {}
  }
  roomBackdrop.refreshTheme();
}
$('themeToggle').onclick = () => applyTheme(currentTheme() === 'dark' ? 'light' : 'dark', {persist: true});
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', event => {
  let saved = null;
  try { saved = localStorage.getItem('terraco.theme'); } catch {}
  if (saved !== 'dark' && saved !== 'light') applyTheme(event.matches ? 'dark' : 'light');
});
window.addEventListener('storage', event => {
  if (event.key === 'terraco.theme' && (event.newValue === 'dark' || event.newValue === 'light')) {
    applyTheme(event.newValue);
  }
});
applyTheme(currentTheme());

function setRoomMode(active) {
  document.documentElement.classList.toggle('in-room', active);
  document.body.classList.toggle('in-room', active);
  if (active) window.scrollTo(0, 0);
}

function read(key, fallback) { try { return JSON.parse(localStorage.getItem('terraco.' + key)) ?? fallback; } catch { return fallback; } }
function save(key, value) { try { localStorage.setItem('terraco.' + key, JSON.stringify(value)); } catch { /* Preferences still work for this visit. */ } }

const prefs = {
  alias: read('alias', ''),
  color: nicknameColor(read('color', 'azul')),
  favorites: new Set(read('favorites', []))
};

const lobby = {
  counts: null,
  recentCounts: {},
  capacity: null,
  rodas: [],
  featuredIds: [],
  recurring: false,
  ready: false,
  directoryKey: '',
  lastUpdate: null,
  group: 'Todas',
  browseAll: false,
  page: 'salas',
  returnRoom: null,
  views: new Map(),
  ownerRoomLimit: 5,
  networkAtLimit: false,
  ownershipVersion: 0,
  refreshing: false,
  routeVersion: 0,
  pendingEntry: null,
  reportedRooms: new Set(),
  ownedBeforeCreate: new Set(),
  remainingIdeas: []
};

const syncGate = createSyncGate();

// Null while in the lobby; replaced atomically on every room entry/exit.
let session = null;
const timelineNodes = new Map();

function saveAppearance(name, color) {
  prefs.alias = name;
  prefs.color = nicknameColor(color);
  save('alias', prefs.alias);
  save('color', prefs.color);
  updateProfile();
}

const sending = new Set();
const drafts = createDraftStore((() => { try { return sessionStorage; } catch { return null; } })());
function confirmDraft(roomId, nonce) {
  if (!drafts.confirm(roomId, nonce) || session?.room.id !== roomId) return;
  participants.clearDraftMentions();
  $('draft').value = '';
  updateComposer();
}

function toRoom(row) {
  return {...row, group: 'Rodas', art: 'bubble', color: 'orange', description: 'Roda criada por ' + row.host + '.'};
}

async function post(room, body, options = {}) {
  return requestJson('/api/rooms/' + room.id, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), ...options});
}

const moderation = initModeration({getRoom: () => session?.room || null, post, read, save});
const lobbyView = initLobbyView({prefs, lobby, rooms, favPage, elem, icon, setText, tile, save, $});

const tabChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('terraco.room') : null;
if (tabChannel) tabChannel.onmessage = ({data}) => {
  if (session && data?.roomId) {
    exitToLobby(data.roomId === session.room.id
      ? 'Você abriu a sala “' + data.roomName + '” em outra aba.'
      : 'Você entrou na sala “' + data.roomName + '” em outra aba.');
  }
};

async function refreshCounts() {
  if (lobby.refreshing) return;
  lobby.refreshing = true;
  const version = lobby.ownershipVersion;
  try {
    const directory = await requestJson('/api/rooms?directory=1');
    if (version !== lobby.ownershipVersion) return;
    if (!directory?.counts || !Array.isArray(directory.rodas) || !(directory.capacity > 0)) {
      throw new Error('Diretório de salas indisponível');
    }
    lobby.counts = directory.counts;
    lobby.capacity = directory.capacity;
    lobby.recentCounts = directory.recent || {};
    lobby.featuredIds = directory.featured || [];
    lobby.recurring = directory.recurring;
    lobby.ready = true;
    lobby.ownerRoomLimit = directory.ownerRoomLimit ?? 5;
    lobby.networkAtLimit = directory.networkAtLimit;
    const nextKey = directoryRenderSignature(directory, [...directory.rodas, ...rooms]);
    if (nextKey !== lobby.directoryKey) {
      lobby.directoryKey = nextKey;
      lobby.rodas = directory.rodas.map(toRoom);
      lobbyView.renderCards();
    } else lobbyView.updateCounts();
    lobbyView.renderOwnedRooms();
    lobby.lastUpdate = new Date();
    syncGate.success();
    $('directoryStatus').hidden = true;
  } catch (error) {
    if (version !== lobby.ownershipVersion) return;
    syncGate.failure(error);
    const status = $('directoryStatus');
    const time = lobby.lastUpdate?.toLocaleTimeString('pt-BR');
    if (error?.status === 429) setText(status, error.message);
    else setText(status, time
      ? 'Não foi possível atualizar o saguão. As salas e as vagas exibidas são das ' + time + '. Tentando novamente…'
      : 'Não foi possível carregar as salas. Tentando novamente…');
    status.hidden = false;
    if (!lobby.ready) {
      lobby.ready = true;
      lobbyView.renderCards();
    }
  } finally {
    lobby.refreshing = false;
  }
}

document.querySelector('.skip').onclick = event => {
  event.preventDefault();
  $('main').focus();
};

function updateProfile() {
  const profile = $('profile');
  profile.querySelector('span').textContent = prefs.alias || 'Meu apelido';
  profile.disabled = Boolean(session);
  profile.title = session ? 'Para mudar seu apelido, volte ao saguão.' : 'Editar apelido';
}

function leave() {
  if (!session) return;
  const {room} = session;
  session = null;
  updateProfile();
  post(room, {action: 'leave'}, {keepalive: true}).catch(() => {});
}

function formatTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'});
}

function createMessageNode(m) {
  const item = elem('div', null, 'message' + (m.mine ? ' mine' : ''));
  item.dataset.entryType = 'message';
  item.dataset.id = m.id;
  item.dataset.sent = m.sent;
  const address = m.recipientName ? ' para ' + m.recipientName + (m.forMe ? ' (você)' : '') : '';
  if (m.forMe) item.classList.add('addressed');
  if (m.recipientName && m.recipientColor) {
    item.classList.add('directed');
    applyNicknameColor(item, m.recipientColor);
  }
  const label = elem('small', m.nickname + (m.mine ? ' (você)' : '') + address + ' · ' + formatTime(m.sent));
  if (m.mine) item.append(label);
  else {
    const header = elem('div', null, 'message-meta');
    header.append(label);
    moderation.decorate(item, header, m);
    item.append(header);
  }
  item.append(elem('p', m.body));
  return item;
}

function createEventNode(e) {
  const item = elem('div', null, 'room-event');
  item.dataset.entryType = 'event';
  item.dataset.id = e.id;
  item.dataset.sent = e.sent;
  item.textContent = formatTime(e.sent) + ' · ' + e.nickname + (e.kind === 'join' ? ' entrou na sala.' : ' saiu da sala.');
  return item;
}

function insertTimelineItem(log, current, entry, item) {
  const next = Array.from(log.children).find(el => compareTimelineEntries(current.entries.get(el.dataset.key), entry) > 0);
  log.insertBefore(item, next || null);
}

function renderMessages(current, result) {
  const log = $('messages'), atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  const {dropped, added, receipts, empty} = reconcileTimeline(current, result);
  for (const key of dropped) {
    timelineNodes.get(key)?.remove();
    timelineNodes.delete(key);
  }
  for (const entry of added) {
    const item = entry.isEvent ? createEventNode(entry.data) : createMessageNode(entry.data);
    item.dataset.key = entry.key;
    timelineNodes.set(entry.key, item);
    insertTimelineItem(log, current, entry, item);
  }
  for (const receipt of receipts) confirmDraft(current.room.id, receipt);
  if (atEnd) log.scrollTop = log.scrollHeight;
  setText($('status'), empty ? 'A sala está aberta. Comece a conversa!' : '');
}

function renderPresence(result) {
  const self = result.participants.find(p => p.mine);
  if (self && self.nickname !== prefs.alias) { prefs.alias = self.nickname; save('alias', prefs.alias); updateProfile(); }
  participants.update(result.participants);
  const recent = result.participants.filter(p => !p.mine && p.recent).map(p => p.nickname);
  setText($('arrival'), recent.length ? 'Por aqui há pouco: ' + recent.join(', ') + '.' : '');
}

async function poll() {
  const current = session;
  if (!current || current.polling) return;
  current.polling = true;
  try {
    const result = await post(current.room, {
      action: 'poll',
      nickname: prefs.alias,
      color: prefs.color,
      confirmColor: current.confirmEntryColor,
      heartbeat: !current.confirmEntryColor,
      after: current.lastId,
      afterEvent: current.lastEvent
    });
    if (session === current) {
      current.confirmEntryColor = false;
      syncGate.success();
      renderMessages(current, result);
      renderPresence(result);
      $('messages').setAttribute('aria-live', 'polite');
    }
  } catch (error) {
    if (session !== current) return;
    const notice = drafts.get(current.room.id)?.nonce
      ? 'Envio sem confirmação. ' + error.message : error.message;
    if (error.status === 409) exitToLobby(notice);
    else if (error.status === 410) exitToLobby(notice, {leaveRoom: true});
    else {
      syncGate.failure(error);
      $('status').textContent = error.status === 429 ? error.message : 'Conexão interrompida. Tentando reconectar…';
    }
  } finally {
    current.polling = false;
  }
}

function openRoom(room) {
  syncGate.reset();
  session = createRoomSession(room);
  timelineNodes.clear();
  $('arrival').textContent = '';
  $('messages').setAttribute('aria-live', 'off');
  $('messages').replaceChildren();
  $('status').textContent = 'Conectando…';
  tabChannel?.postMessage({roomId: room.id, roomName: room.name});
  updateProfile();
  moderation.open(room);
  $('report').hidden = room.group !== 'Rodas';
  $('report').disabled = lobby.reportedRooms.has(room.id);
  $('reportStatus').textContent = $('report').disabled ? 'Denúncia registrada.' : '';
  $('chatTitle').textContent = room.name;
  $('chatDesc').textContent = room.description;
  $('chatArt').replaceChildren(tile(room));
  participants.reset();
  $('emojiPicker').open = false;
  $('draft').value = drafts.get(room.id)?.text || '';
  participants.restoreMentions(drafts.get(room.id)?.literalMentions);
  updateComposer();
  $('lobby').hidden = true;
  $('roomView').hidden = false;
  setRoomMode(true);
  document.title = room.name + ' · Terraço';
  $('main').focus({preventScroll: true});
  poll();
}

const draftField = $('draft');
const participants = initParticipants(recipient => {
  if (!session || draftField.readOnly) return;
  storeEditedDraft(recipient);
}, literalMentions => {
  if (session) drafts.save(session.room.id, {...drafts.get(session.room.id), text: draftField.value, literalMentions});
});

function storeEditedDraft(recipient) {
  if (!session) return;
  const roomId = session.room.id;
  const draft = editDraft(drafts.get(roomId), draftField.value, recipient);
  const literalMentions = participants.syncMentions();
  drafts.save(roomId, {...draft, literalMentions});
  updateComposer();
}

for (const [symbol, label] of [
  ['😂', 'Rindo às lágrimas'], ['❤️', 'Coração vermelho'], ['🤣', 'Rolando de rir'],
  ['👍', 'Joinha'], ['😭', 'Aos prantos'], ['🙏', 'Mãos juntas'], ['😘', 'Mandando um beijo'],
  ['🥰', 'Rosto com corações'], ['😍', 'Olhos de coração'], ['😊', 'Sorriso']
]) {
  const choice = elem('button');
  choice.type = 'button';
  choice.setAttribute('aria-label', 'Inserir emoji: ' + label);
  choice.title = label;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', '/emoji.svg#e' + symbol.codePointAt(0).toString(16));
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  choice.append(svg);
  choice.onmousedown = event => {
    if (document.activeElement === draftField) event.preventDefault();
  };
  choice.onclick = () => {
    if (!session || draftField.readOnly) return;
    const start = draftField.selectionStart, end = draftField.selectionEnd;
    draftField.focus();
    if (draftField.value.length - (end - start) + symbol.length > draftField.maxLength) {
      setText($('sendStatus'), 'O emoji não cabe na mensagem. Encurte o texto para inseri-lo.');
      return;
    }
    draftField.setRangeText(symbol, start, end, 'end');
    $('emojiPicker').open = false;
    draftField.dispatchEvent(new Event('input', {bubbles: true}));
  };
  $('emojiChoices').append(choice);
}

$('emojiPicker').addEventListener('toggle', () => {
  const log = $('messages');
  if (log.scrollHeight - log.scrollTop - log.clientHeight < 120) log.scrollTop = log.scrollHeight;
});

function updateComposer() {
  if (!session) return;
  const roomId = session.room.id;
  const busy = sending.has(roomId);
  const recipient = drafts.get(roomId)?.recipient;
  $('recipientBar').hidden = !recipient;
  if (recipient) {
    setText($('recipientLabel'), 'Para @' + (recipient.label || recipient.nickname) + ' · Visível para a sala');
  }
  draftField.setAttribute('aria-describedby', recipient ? 'recipientLabel sendStatus' : 'sendStatus');
  $('clearRecipient').disabled = busy;
  if (busy) participants.close();
  const button = $('composer').querySelector('button[type="submit"]');
  for (const choice of $('emojiChoices').children) choice.disabled = busy;
  renderSendControls(draftField, button, $('sendStatus'), drafts.get(roomId), busy);
}

$('draft').oninput = () => {
  if (session) storeEditedDraft(drafts.get(session.room.id)?.recipient);
};

$('composer').onsubmit = async event => {
  event.preventDefault();
  if (participants.requestMentionChoice()) return;
  const current = session, text = $('draft').value, body = text.trim();
  if (!current || !body || sending.has(current.room.id)) return;
  const room = current.room;
  const previous = drafts.get(room.id);
  const recipient = previous?.recipient;
  const draft = editDraft(previous, text, recipient);
  try {
    const {nonce, result, failed, status, cancelled} = await deliverDraft(draft, {
      online: navigator.onLine !== false,
      confirmResend: () => window.confirm('A mensagem pode já ter sido publicada. O histórico da sala dura duas horas. Quer publicar a mensagem novamente?'),
      onPending(attempt) {
        drafts.save(room.id, attempt);
        sending.add(room.id);
        updateComposer();
      },
      send: nonce => post(room, {
        action: 'send',
        nickname: prefs.alias,
        color: prefs.color,
        body,
        nonce,
        recipient: recipient?.id,
        after: current.lastId,
        afterEvent: current.lastEvent
      })
    });
    if (cancelled) return;
    if (failed) {
      // A poll can confirm delivery before the original request times out.
      if (nonce && drafts.get(room.id)?.nonce !== nonce) return;
      drafts.save(room.id, failed);
      if (session === current && status === 409) exitToLobby(failed.sendError);
      else if (session === current && status === 410) exitToLobby(failed.sendError, {leaveRoom: true});
      return;
    }
    confirmDraft(room.id, nonce);
    if (session?.room.id === room.id) {
      if (session === current) renderMessages(current, result);
      $('messages').scrollTop = $('messages').scrollHeight;
      $('draft').focus();
    }
  } finally {
    sending.delete(room.id);
    if (session?.room.id === room.id) updateComposer();
  }
};

// Single exit path for forced departures (full room, another tab, closed or invalid invite).
// The URL is normalised first so reloads and Back never re-enter the room we just left.
async function exitToLobby(message, {leaveRoom = false} = {}) {
  moderation.close();
  if (leaveRoom) leave();
  else { session = null; updateProfile(); }
  history.replaceState(null, '', '#' + lobby.page);
  await route();
  $('routeNotice').textContent = message;
  $('routeNotice').hidden = false;
  if (leaveRoom) ($('ownedRooms').querySelector('a') || $('newRoda')).focus();
}

async function route(createdRoom = null) {
  const version = ++lobby.routeVersion;
  const previousDirectory = lobby.page;
  const roomId = location.hash.startsWith('#sala/') ? location.hash.slice(6) : null;
  if (session) {
    if (session.room.id === roomId) return;
    if (!window.confirm('Sair da sala “' + session.room.name + '”?')) {
      history.replaceState(null, '', '#sala/' + session.room.id);
      return;
    }
  }
  moderation.close();
  if (roomId) {
    lobby.returnRoom = roomId;
    document.querySelector('.back').href = '#' + lobby.page;
  } else {
    const nextPage = favPage() ? 'favoritas' : 'salas';
    if (nextPage !== lobby.page) {
      lobby.views.set(lobby.page, {group: lobby.group, query: $('query').value});
      lobby.page = nextPage;
      const saved = lobby.views.get(nextPage);
      lobby.group = saved?.group || 'Todas';
      $('query').value = saved?.query || '';
    }
  }
  leave();
  for (const dialog of [$('shareDialog'), $('createDialog')]) if (dialog.open) dialog.close();
  $('routeNotice').hidden = true;
  let room = createdRoom?.id === roomId ? createdRoom : rooms.find(candidate => candidate.id === roomId);
  if ($('nickname').open) { lobby.pendingEntry = null; $('nickname').close(); }
  $('lobby').hidden = false;
  $('roomView').hidden = true;
  setRoomMode(false);
  const directoryLink = $('directoryLink');
  directoryLink.href = favPage() ? '#salas' : '#favoritas';
  directoryLink.replaceChildren(icon(favPage() ? 'back' : 'star'), favPage() ? 'Saguão' : 'Favoritas');
  document.querySelector('.hero').hidden = favPage();
  document.querySelector('.directory').style.paddingTop = favPage() ? '32px' : '';
  document.title = favPage() ? 'Salas favoritas · Terraço' : 'Terraço · Salas de bate-papo';
  for (const button of document.querySelector('.filters').children) button.setAttribute('aria-pressed', button.textContent === lobby.group);
  lobbyView.renderCards();
  $('createBar').hidden = favPage();
  if (roomId && !room) {
    try {
      const result = await requestJson('/api/rooms/' + encodeURIComponent(roomId));
      if (version !== lobby.routeVersion) return;
      room = toRoom(result);
    } catch (error) {
      if (version === lobby.routeVersion) exitToLobby([404, 410].includes(error.status) ? error.message : 'Não foi possível abrir o convite. Atualize a página para tentar novamente.', {leaveRoom: true});
      return;
    }
  }
  if (room) {
    if (room === createdRoom) openRoom(room);
    else dialogs.editName(room);
  } else {
    if (lobby.returnRoom) {
      const origin = [...document.querySelectorAll('.card-link')].find(link => link.hash === '#sala/' + lobby.returnRoom);
      (origin || $('query')).focus();
      lobby.returnRoom = null;
    } else if (lobby.page !== previousDirectory) $('listTitle').focus();
    refreshCounts();
  }
}

const dialogs = initDialogs({
  prefs,
  lobby,
  getSession: () => session,
  saveAppearance,
  openRoom,
  route,
  refreshCounts,
  renderOwnedRooms: lobbyView.renderOwnedRooms,
  toRoom,
  requestJson,
  roomNameKey,
  topicIdeas,
  nicknameColors,
  applyNicknameColor,
  $
});

$('report').onclick = async () => {
  const room = session?.room;
  if (!room) return;
  $('report').disabled = true;
  try {
    await post(room, {action: 'report'});
    lobby.reportedRooms.add(room.id);
    if (session?.room === room) $('reportStatus').textContent = 'Denúncia registrada.';
  } catch {
    if (session?.room === room) {
      $('report').disabled = false;
      $('reportStatus').textContent = 'Não foi possível registrar. Tente novamente.';
    }
  }
};

window.addEventListener('pagehide', () => leave());
window.addEventListener('pageshow', event => { if (event.persisted) route(); });
window.addEventListener('beforeunload', event => {
  if (session) { event.preventDefault(); event.returnValue = true; }
});
window.addEventListener('hashchange', () => route());
updateProfile();
route();
setInterval(() => { if (document.hidden || !syncGate.ready()) return; if (session) poll(); else refreshCounts(); }, 4000);
function resumeSync() {
  if (document.hidden || !syncGate.resume()) return;
  if (session) poll(); else refreshCounts();
}
document.addEventListener('visibilitychange', resumeSync);
window.addEventListener('online', resumeSync);
