import {computeBackoffMs} from './rooms.js';

// DOM-free room state: timeline reconciliation, per-room drafts and the polling gate.

export function createRoomSession(room) {
  return {
    room,
    lastId: 0,
    lastEvent: null,
    historySince: 0,
    confirmEntryColor: true,
    polling: false,
    entries: new Map(), // key -> {key, isEvent, id, sent, data}
    removed: new Set()
  };
}

// Same timestamp: events first, then ascending id.
export function compareTimelineEntries(a, b) {
  if (a.sent !== b.sent) return a.sent - b.sent;
  if (a.isEvent !== b.isEvent) return a.isEvent ? -1 : 1;
  return a.id - b.id;
}

// Applies a poll/send result to the session and reports what the view must change.
export function reconcileTimeline(session, result) {
  session.historySince = Math.max(session.historySince, result.historySince || 0);
  for (const id of result.removed || []) session.removed.add(id);

  const dropped = [];
  for (const [key, entry] of session.entries) {
    if (entry.sent <= session.historySince || (!entry.isEvent && session.removed.has(entry.id))) {
      session.entries.delete(key);
      dropped.push(key);
    }
  }

  const added = [], receipts = [];
  const admit = (entry) => {
    if (entry.sent <= session.historySince || session.entries.has(entry.key)) return;
    if (!entry.isEvent && session.removed.has(entry.id)) return;
    session.entries.set(entry.key, entry);
    added.push(entry);
  };
  for (const data of result.messages || []) {
    if (data.receipt) receipts.push(data.receipt);
    session.lastId = Math.max(session.lastId, data.id);
    admit({key: 'message-' + data.id, isEvent: false, id: data.id, sent: data.sent, data});
  }
  for (const data of result.events || []) {
    session.lastEvent = Math.max(session.lastEvent ?? 0, data.id);
    admit({key: 'event-' + data.id, isEvent: true, id: data.id, sent: data.sent, data});
  }
  return {dropped, added, receipts, empty: session.entries.size === 0};
}

// Drafts survive reloads through the given Storage (null disables persistence).
export function createDraftStore(storage, storageKey = 'terraco.drafts') {
  let drafts = {};
  try { drafts = JSON.parse(storage?.getItem(storageKey)) || {}; } catch { /* start empty */ }
  const persist = () => { try { storage?.setItem(storageKey, JSON.stringify(drafts)); } catch { /* memory only */ } };
  return {
    get: roomId => drafts[roomId],
    save(roomId, draft) {
      if (draft.text || draft.nonce || draft.recipient || draft.literalMentions?.length) drafts[roomId] = draft;
      else delete drafts[roomId];
      persist();
    },
    // True when the receipt matched the pending attempt and the draft was cleared.
    confirm(roomId, nonce) {
      const draft = drafts[roomId];
      if (!nonce || draft?.nonce !== nonce) return false;
      this.save(roomId, {text: '', recipient: draft.recipient});
      return true;
    }
  };
}

// Decides when the next poll may run, honouring Retry-After over exponential backoff.
export function createSyncGate({clock = Date.now, backoff = computeBackoffMs} = {}) {
  let failureStreak = 0, nextAt = 0, rateLimitedUntil = 0;
  const reset = () => {
    failureStreak = 0;
    if (clock() >= rateLimitedUntil) nextAt = 0;
  };
  return {
    ready: () => clock() >= nextAt,
    success: reset,
    reset,
    failure(error) {
      if (error?.retryAfterMs) {
        rateLimitedUntil = Math.max(rateLimitedUntil, clock() + error.retryAfterMs);
        nextAt = rateLimitedUntil;
        return;
      }
      failureStreak = Math.min(failureStreak + 1, 4);
      nextAt = clock() + backoff(failureStreak);
    },
    // Returning to the page or network retries at once, unless the server asked us to wait.
    resume() {
      if (clock() < rateLimitedUntil) return false;
      failureStreak = 0;
      nextAt = 0;
      return true;
    }
  };
}
