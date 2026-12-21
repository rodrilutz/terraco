# Repository Guidelines

## Environment & Commands

- Requires **Node.js ≥ 22.13.0** and zero runtime npm dependencies (`rollup` is the only `devDependency`).
- Shell on Windows is **PowerShell 5.1**: avoid `&&`/`||` and POSIX commands; use `Get-ChildItem -Force` and `;`.
- Run local server: `node scripts/local.mjs` (or `terraco.cmd` on Windows) -> `http://127.0.0.1:4173/`.
- Full validation (syntax + tests + Worker bundle): `npm run check` (`scripts/check.mjs`).
- Tests (quiet dot output): `npm test` | verbose: `npm run test:verbose`
- By domain: `node --test scripts/client.test.mjs` | `node --test scripts/api.test.mjs` | `node --test scripts/runtime.test.mjs`
- Build deployable Worker (`dist/`): `npm run build` (requires `npm ci`).
- Moderation CLI: `node scripts/moderar.mjs listar | arquivar <ID|roda-UUID> | remover <ID> | encerrar <roda-UUID>` (honours `TERRACO_DB`).

## Module Map

### Backend & Edge
- `api.mjs` — Room/message/presence domain handlers (`api(request, db, clientAddress, now)`, `purgeExpiredMessages`, `leaveRoom`).
- `api-protection.mjs` — HTTP admission, signed `terraco` cookie, IPv4/IPv6 `/64` HMAC hashing, CSRF (`Origin`/`Sec-Fetch-Site`), rate limits, 8 KiB JSON reader.
- `scripts/local.mjs` — Local `node:http` server serving `public/` and `/api/*`; supports `PORT`, `HOST`, `TERRACO_DB`.
- `scripts/worker.mjs` — Cloudflare Worker entry (`fetch` + `scheduled`).
- `scripts/http-assets.mjs` — Single source of truth for `securityHeaders` (CSP/nosniff/referrer) and `mimeTypes`.
- `scripts/sqlite-db.mjs` — Idempotent SQL migration runner (`openMigratedDb`) and D1 wrapper with `SAVEPOINT`-backed `db.batch()` (`wrapSqliteAsD1`).
- `scripts/build.mjs` — Bundles `worker.mjs` + `public/` assets into `dist/` via Rollup.
- `scripts/check.mjs` — Runs `node --check`, `scripts/*.test.mjs`, and `build.mjs`.
- `scripts/moderar.mjs` — Terminal moderation tool for messages and rodas.

### Frontend (`public/` — zero-build ES modules served directly)
- `app.js` — Routing (`#salas`, `#favoritas`, `#sala/<id>`), room session lifecycle, timeline DOM, composer/emoji picker, sync loop, `BroadcastChannel('terraco.room')`.
- `lobby-view.js` — Lobby card grid (`3 × 3` preview via `homePreviewRooms`), category filters, owned rodas list, and `topicIdeas`.
- `dialogs.js` — `#nickname`, `#createDialog`, `#shareDialog`, and `.color-options` initialization.
- `room-session.js` — Pure DOM-free room state: `createRoomSession`, `reconcileTimeline`, `compareTimelineEntries`, `createDraftStore`, `createSyncGate`.
- `rooms.js` — Fixed room catalog (13 rooms), `previewLimit = 9`, `foldText`, `roomNameKey`, `hasVacancy`, `homePreviewRooms`, `filterRoomCatalog`, `directoryRenderSignature`, `computeBackoffMs`.
- `participants.js` — Pure `createMentionTracker` + `initParticipants` DOM/ARIA adapter.
- `message-delivery.js` — Idempotent sending (`deliverDraft`, `editDraft`, `renderSendControls`) with 2h retry confirmation.
- `moderation.js` — Per-room muting and message reporting dialogs.
- `room-api.js` — `requestJson` wrapper (timeout, `Retry-After` parsing, safe non-JSON errors).
- `colors.js` / `art.js` — Nickname color palette and pixel-art canvas illustrations.
- `index.html`, `style.css`, `emoji.svg`, `favicon.svg` — Static assets (auto-discovered by extension).

## Effective SQL Schema (after `drizzle/0012_explicit_leave_clock.sql`)

- **Tables:** `messages`, `presence`, `rodas` (with `name_key`, `creation_network`), `room_reports`, `room_reviews`, `room_activity`, `room_departures`, `room_events`, `message_reports`, `message_reviews`, `session_signing_key`, `room_quota_secret`, `api_rate_windows`.
- **Views:** `moderation_queue`, `room_moderation_queue`.
- **Active triggers:**
  - `activity_on_entry`, `activity_on_return`, `activity_on_message`, `activity_expiration` (`0002`).
  - `remove_reviewed_message` (`0003`).
  - `visit_on_entry`, `visit_on_heartbeat`, `record_departure`, `clean_roda_visits` (`0004`).
  - `clean_closed_roda` (`0012` — deletes `messages`, `presence`, `room_departures`, `room_events`).
  - `roda_on_entry`, `roda_on_heartbeat` (`0007`).
  - `close_reviewed_roda`, `close_updated_roda` (`0011`).
  - Note: `visit_on_leave` and `roda_on_leave` were **dropped in `0012`**; leaving is computed in `api.mjs#leaveRoom` using the injected `now`.

## Invariants & Conventions

- Shared durations: `activeWindow = 35s`, `emptyLifetime = 30m`, `messageLifetime = 2h` are mirrored in SQL triggers/views — changing them requires a new migration.
- Never alter `public/` into a bundler-only layout; `scripts/local.mjs` serves `public/*.js` directly to the browser.
- Full rooms (`30/30`) are excluded from lobby/search/categories and shown only in `#favoritas`.
- Never delete or corrupt `.chat-data/terraco.sqlite`; use `:memory:` or a temp `TERRACO_DB` in tests.
- Historical notes live in `docs/archive/` (do not treat archived docs as current spec).
- Commits: short imperative subject; explain behavior and verification in PRs.
