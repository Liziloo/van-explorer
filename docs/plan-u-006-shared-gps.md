# U-006 Implementation Plan — Shared GPS Source (OwnTracks webhook + in-app beacon)

**Backlog item:** U-006 in [`docs/upgrade-backlog.md`](upgrade-backlog.md)
**Status:** ready to implement · **Branch:** `feature/u-006-shared-gps` (create from `main`)
**Target:** One GPS source on a parent's phone drives every child device (GPS-less
Wi-Fi iPads / Kindle Fire included), either via a parent phone running the app in Child
View (beacon) or an OwnTracks HTTP-mode webhook.

## Locked decisions (from product owner)

1. **Precedence:** when shared GPS mode is configured **and** a fresh shared position is
   available, **all child devices follow the shared source** (ignore their own fixes for
   display). The parent device acting as an in-app beacon still uses its own GPS — that
   *is* the shared source. If the shared source is configured but not available/stale,
   fall back to the existing per-device behaviour (local GPS if available, otherwise
   "Waiting for GPS…" / Demo Mode).
2. **Latency:** shorten the position refresh when shared GPS mode is configured. Add a
   lightweight position endpoint and poll it every **5 s** (constant
   `SHARED_POSITION_POLL_MS = 5000`) while a run is active and shared mode is on. Keep
   the existing full `/api/runs/active` poll at 45 s.
3. **Mode model:** a single app-wide parent-controlled setting
   `gps_source.mode = 'device' | 'shared'` (default `'device'` → zero behaviour change
   until a parent opts in). A webhook token is generated/rotated by a parent.
4. **Tokens:** one global token in `app_settings` (not per-run) so OwnTracks is
   configured once; the endpoint always updates whichever run is active/paused. Parent
   can rotate/disable. (Rationale: pasting a new URL every trip is bad UX for OwnTracks.)
5. **Phase A (in-app beacon) and Phase B (OwnTracks webhook) share the same client
   follower** — implement both in this feature branch.
6. **No database migration needed**: reuse `app_settings` (`0003_settings.sql`) for
   `gps_source` JSON. Latest migration is `0006`.
7. **Works offline/Demo Mode unchanged**: Demo Mode remains a manual local override; it
   ignores shared fixes while active, and never writes server state.

## Current behaviour (starting point)

- Each child client tracks its own position with `startRealTracking()`
  (`src/services/location_service.js`, `navigator.geolocation.watchPosition`), rejects
  fixes with `accuracy > 10000 m` and fixes older than `120000 ms`
  (`MAX_ACCEPTABLE_ACCURACY_M`, `DEFAULT_MAX_STALE_MS`).
- `src/main.js` `runChildApp()` owns the session: `handleLocationUpdate(loc)` computes
  nearest route point, progress, current leg/stop, dashboard, arrival, POI discovery
  proximity, dead reckoning, and calls `runSync.syncRuntimeState({...})` plus
  `runSync.checkDeviationAndReroute(...)`. It also holds `isDemoMode`,
  `startDeadReckoning()`, `setGpsWaiting(visible)`, the GPS error overlay wiring, and the
  demo-mode buttons.
- `src/services/run_sync.js` (`createRunSync(runId, { onRunUpdated, onRouteUpdated,
  syncService })`) exposes `sendDiscovery`, `sendChoiceSelection`, `syncRuntimeState`
  (PATCH `/api/runs/:id/state`, throttled 25 s / immediate on leg/stop change),
  `checkDeviationAndReroute`, `startPolling(45000)` / `stopPolling`. `pollOnce()` is
  visibility-gated and calls `onRunUpdated(run)` with the raw hydrated run.
- Server: `PATCH /api/runs/:id/state` (`server/routes/run_routes.js`) → `updateRunState`
  (`server/repositories/run_state_repository.js`): accepts partial
  `last_lat`, `last_lng`, `last_gps_at`, `progress`, `cur_leg`, `cur_stop`; GPS fields
  have a newest-timestamp-wins guard (`run.last_gps_at >= incoming → gps_ignored`).
  `GET /api/runs/active` returns the hydrated run (`getActiveRunHydrated`).
- `src/services/run_adapter.js` `normalizeRunToTripView(run)` already exposes
  `lastLat` / `lastLng` / `lastGpsAt` from `trip_runs`, and `decodePolyline` exists both
  client-side (`run_adapter.js`) and server-side (`server/services/route_service.js`).
  `shared/geo_utils.js` exports `haversineMeters`, `distanceToPolylineMeters`.
- Routes are registered in `server/app.js` inside `if (db) { app.use(authenticateRequest);
  app.use(createAuthRouter(db)); ... }`. `authenticateRequest` only attaches `req.user`;
  it does not reject, so a webhook route can be registered there without `requireAuth`.
- Settings precedent: `server/services/theme_service.js` upserts JSON into `app_settings`
  (`key`, `value_json`, `updated_at`, `ON CONFLICT(key) DO UPDATE`), and
  `server/routes/theme_routes.js` shows the router + `createAuthMiddleware(db)` pattern
  (`requireParent`). Tests use `node:test` + `supertest` + `openDb(':memory:')`/`migrate`
  (see `tests/server/theme_routes.test.js`, `tests/server/run_routes.test.js`).
- Client tests are plain `node:test` against ES modules (see
  `tests/client/run_sync.test.js`, `run_adapter.test.js`, `location_service_v2.test.js`).
- New client modules must be added to `APP_SHELL` in `service-worker.js` (checked by
  `tests/server/service_worker_shell.test.js`).
- Parent UI: `src/parent/live_run_panel.js` (`renderLiveRunPanel`) is the parent live-run
  screen (`#/parent/run`); `src/parent/trip_list.js`, `trip_editor.js` etc. follow the
  same vanilla pattern using `apiGet/apiPatch/apiPost`, `escapeHtml`, `errorText`.

## Behaviour specification

### Mode & settings

- Stored in `app_settings` under key `gps_source` as JSON:
  ```json
  { "mode": "device", "token": "<64 hex chars>", "token_created_at": "<ISO>", "updated_at": "<ISO>" }
  ```
- Default (no row): `mode: 'device'`, token lazily generated on first read/rotate.
- `mode === 'shared'` → shared mode configured.
- Token: `crypto.randomBytes(32).toString('hex')`. Verification: constant-time compare
  with `crypto.timingSafeEqual` (length-check first). Never log the token; never return
  it from public/child endpoints.
- A fresh shared position means `trip_runs.last_lat/last_lng/last_gps_at` exist and
  `now - Date.parse(last_gps_at) <= 120000` (same staleness window as local fixes) and
  the timestamp is not absurdly in the future (allow small skew, e.g. ≤ 60 s).

### Sources, precedence, writing rules

| Device / actor | When shared mode is `'device'` | When shared mode is `'shared'` |
| --- | --- | --- |
| Child device (Child View) | Current behaviour: own GPS → `handleLocationUpdate` → PATCH state incl. position | Follows shared position when fresh; **does not** feed its own GPS to the display and **does not** write `last_lat/last_lng/last_gps_at`. Still PATCHes `progress`/`cur_leg`/`cur_stop` derived from the shared fix (no position fields). Falls back to local GPS only if shared is unavailable/stale. |
| Parent device in Child View (`options.isParent === true`) | Current behaviour | **Beacon:** keeps its own local GPS flowing into `handleLocationUpdate` and PATCHes full state (position + derived fields). Parent devices without local GPS follow shared like a child. |
| OwnTracks webhook | Accepted but mode `'device'`: should the endpoint still update position? **Yes** — accept and store (useful for testing/debug), clients just won't follow it until mode is `'shared'`. Document this. | Updates active/paused run position (+ server-derived progress when route geometry exists). |

- Server defense in depth: in `PATCH /api/runs/:id/state`, if shared mode is enabled and
  `req.user.role !== 'parent'`, **strip** `last_lat`, `last_lng`, `last_gps_at` from the
  payload before `updateRunState`; still apply `progress`/`cur_leg`/`cur_stop` (request
  still returns 200). This protects against stale clients/cached JS.
- `updateRunState`'s existing stale guard is the single authority for rejecting older
  GPS timestamps (webhook `tst`, beacon patches, child progress-only patches).

### Client follow / fallback logic (`src/main.js`)

- Track: `gpsSource` (`'device' | 'shared'`, from `normalizeRunToTripView(run).gpsSource`
  / raw `run.gps_source` in `onRunUpdated`), `lastSharedFix` and `lastLocalFix`.
- `followShared` is true when `gpsSource === 'shared'`, `isDemoMode` is false, a fresh
  shared fix exists, and this device is not a parent beacon with fresh local GPS.
- Shared fixes are fed into the existing `handleLocationUpdate(loc)` with
  `{ latitude, longitude, timestamp: Date.parse(last_gps_at), source: 'shared' }` (no
  `accuracy`, `estimated` unset). Everything downstream (progress, leg/stop, dashboard,
  arrival auto-open, POI proximity, dead reckoning speed estimate, reroute check) reuses
  existing logic.
- When `loc.source === 'shared'`: call `runSync.syncRuntimeState({ progress, cur_leg,
  cur_stop })` only (omit the three GPS fields). When `loc.source === 'local'` (beacon
  or device mode): unchanged payload including `last_lat`/`last_lng`/`last_gps_at`.
- When shared mode is configured but no fresh shared fix arrives (stale/missing/network):
  - If the device has no fresh local fix: show the waiting bar
    (`setGpsWaiting(true)`) with text "Waiting for shared GPS…"; attempt
    `startDeadReckoning()` (existing speed/timeout limits); the "Use Demo Mode" button
    stays available.
  - If the device has a fresh local fix (child device): fall back to displaying the
    local fix as today (still subject to the server-side position strip in shared mode).
- Parent beacon: parent devices with local GPS keep normal local tracking even in shared
  mode; their PATCHes carry position (allowed by role).
- Demo Mode: `initMockTracking()` sets `isDemoMode`; shared fixes are ignored while
  `isDemoMode` is true (and no state sync happens, as today). Selecting Demo Mode on the
  waiting bar/error overlay overrides shared following until reload.
- Switching mode at runtime: each `onRunUpdated` (45 s full poll) refreshes `gpsSource`;
  start/stop shared polling and update UI accordingly. On initial load (`runChildApp`),
  if `gpsSource === 'shared'`, start shared position polling immediately.

### Latency / polling

- Keep `run_sync.js` full poll (`GET /api/runs/active`) at `DEFAULT_POLL_INTERVAL_MS =
  45000` (parent edits, choices).
- Add lightweight position poll to the existing `GET /api/runs/active/position` endpoint
  at `SHARED_POSITION_POLL_MS = 5000` (exported constant from
  `src/services/location_source.js`). Visibility-gated like `pollOnce` (skip when
  `document.visibilityState !== 'visible'`), ignore transient errors, stop when the run
  is missing/ended. Start it only when shared mode is active; stop it if mode reverts to
  `device`.

## API contract (update `docs/spec-api.md`)

All app endpoints remain same-origin JSON. New/changed:

| Method | Path | Auth | Request | Response |
| --- | --- | --- | --- | --- |
| GET | `/api/settings/gps-source` | parent | — | `200 { mode: 'device'\|'shared', token, webhook_path, updated_at }` |
| PATCH | `/api/settings/gps-source` | parent | `{ mode: 'device'\|'shared' }` | `200` same shape as GET; `400 {"error":"invalid","field":"mode"}` |
| POST | `/api/settings/gps-source/rotate-token` | parent | `{}` (body optional) | `200 { mode, token, webhook_path, updated_at }` |
| GET | `/api/runs/active/position` | auth (parent or child) | — | `200 { run_id, status, gps_source, last_lat, last_lng, last_gps_at, progress, cur_leg, cur_stop }`; `404 {"error":"not_found"}` when no active/paused run |
| POST | `/api/hooks/owntracks/:token` | token in path (no session) | OwnTracks JSON (see below) | `200 []` for every token-valid request (applied, ignored, stale, no active run, non-location `_type`); `401 {"error":"unauthorized"}` invalid/missing token; `429 {"error":"rate_limited"}` if rate limited |

Changes to existing endpoints:

- `GET /api/runs/active` — add top-level `gps_source: 'device' | 'shared'` to the response
  (additive, backwards compatible; all existing fields untouched).
- `PATCH /api/runs/:id/state` — when `gps_source.mode === 'shared'` and caller role is
  not `parent`, ignore `last_lat`, `last_lng`, `last_gps_at` in the body (apply the rest
  normally, return 200 with the usual state payload). When disabled or role is parent:
  unchanged.

### OwnTracks webhook payload (HTTP mode)

OwnTracks HTTP mode POSTs JSON objects. Minimum handling:

- `_type`: only `"location"` is processed. Any other `_type` (`cmd`, `transition`,
  `waypoint`, `lwt`, `steps`, …) → `200 []`, no state change.
- `lat`, `lon`: finite numbers, `-90..90` / `-180..180`; otherwise ignore (`200 []`).
- `tst`: epoch **seconds** (integer). Convert to ISO string for `last_gps_at`.
  Older/equal to stored `last_gps_at` is ignored by the existing stale guard.
- `acc`: if numeric and `> 10000` (or `< 0`) → ignore fix (`200 []`), matching the client
  accuracy gate. If missing, accept.
- Optional fields (`vel`, `cog`, `alt`, `batt`, `tid`) are accepted but ignored in v1
  (no `trip_runs` columns for them).
- Always respond with JSON body `[]` (OwnTracks expects a JSON array of command objects;
  empty is valid) so the phone clears its spool. Malformed JSON returns `400` via the
  global JSON error handler; a token-valid request with bad/ignored values returns `200 []`
  to avoid OwnTracks retry loops.

## Data model & server services

**No SQL migration.** Use `app_settings` key `gps_source`.

New file `server/services/gps_source_service.js`:

- `const GPS_SOURCE_KEY = 'gps_source';`
- `getGpsSourceSettings(db)` → read `value_json`, normalize defaults, lazily create token
  + persist on first call; return `{ mode, token, tokenCreatedAt, updatedAt }`.
- `getGpsSourceMode(db)` → `'device' | 'shared'` (cheap read used by run routes).
- `setGpsSourceMode(db, mode)` → validate enum (`ApiError.badRequest('mode', ...)`),
  upsert JSON via the same `INSERT ... ON CONFLICT(key) DO UPDATE` pattern as
  `theme_service.saveTheme`.
- `rotateGpsSourceToken(db)` → new token/timestamp, upsert, return settings.
- `verifyGpsSourceToken(db, presented)` → bool via constant-time compare
  (`crypto.timingSafeEqual` after length check; `presented` must be a string).
- `webhookPathFor(token)` → `/api/hooks/owntracks/<token>`.
- `applyOwnTracksLocation(db, body)` → orchestrates:
  1. `body._type !== 'location'` → `{ accepted: false, reason: 'ignored_type' }`.
  2. Validate `lat`/`lon`/`tst`/`acc` (per rules above) → invalid → ignored.
  3. Find the active/paused run: `SELECT * FROM trip_runs WHERE status IN ('active',
     'paused') ORDER BY id DESC LIMIT 1` (same rule as `getActiveRunHydrated`); none →
     ignored (`no_active_run`).
  4. Convert `tst` → `new Date(tst * 1000).toISOString()`.
  5. Call `updateRunState(db, run.id, { last_lat, last_lng, last_gps_at })`.
  6. When `run.route_geom` exists, derive `progress` / `cur_leg` / `cur_stop` (helper
     `computeRunProgress(db, run, lat, lng)` below) and include them in the same
     `updateRunState` payload — but only when the GPS update was not ignored by the
     stale guard (compare incoming timestamp to `run.last_gps_at` first, or check
     `result.gps_ignored`; progress/leg fields are not stale-guarded themselves).
  7. Return `{ accepted: true, runId, gps_ignored }`.
- `computeRunProgress(db, run, lat, lng)` (small, unit-testable):
  - Decode `run.route_geom` with `decodePolyline` exported from
    `server/services/route_service.js`. Empty → return null.
  - Find nearest polyline point to `(lat, lng)` using `haversineMeters` from
    `shared/geo_utils.js` → `progress = len > 1 ? idx / (len - 1) : 0`.
  - Pick `cur_leg` / `cur_stop` mirroring the client: load ordered `run_legs` and their
    non-skipped `run_stops`, compute each leg's end-stop nearest route index, and choose
    the leg whose range contains `idx`; target stop = that leg's end stop (same as
    `main.js` `targetStop`). If ambiguous, return `{ progress, cur_leg: null, cur_stop:
    null }` rather than guessing. Client followers also PATCH progress from the shared
    fix, so both paths converge.

New file `server/routes/gps_source_routes.js`:

- `createGpsSourceRouter(db)`:
  - `GET /api/settings/gps-source` (`requireParent`)
  - `PATCH /api/settings/gps-source` (`requireParent`)
  - `POST /api/settings/gps-source/rotate-token` (`requireParent`)
  - `GET /api/runs/active/position` (`requireAuth`) — read newest active/paused run's
    single row (id, status, last_lat/lng/gps_at, progress, cur_leg_id, cur_stop_id),
    return `{ run_id, status, gps_source: getGpsSourceMode(db), last_lat, last_lng,
    last_gps_at, progress, cur_leg, cur_stop }`, or `404 {"error":"not_found"}`.
    (Cheap single-row read designed for 5 s polling.)

New file `server/routes/location_hook_routes.js`:

- `createLocationHookRouter(db)`:
  - `POST /api/hooks/owntracks/:token` — no `requireAuth`.
    1. Simple in-memory rate limiter (e.g. per IP+token bucket ~30 req / 10 s → `429
       {"error":"rate_limited"}`); no new dependency; resets on restart.
    2. `verifyGpsSourceToken` → invalid → `401 {"error":"unauthorized"}`.
    3. `applyOwnTracksLocation(db, req.body ?? {})` → `res.status(200).json([])`.
    4. Never log the token; log only `req.ip`/reason if needed.
  - Mount in `server/app.js` inside the existing `if (db)` block after
    `app.use(authenticateRequest)` (that middleware only attaches `req.user`; it never
    rejects): `app.use(createGpsSourceRouter(db)); app.use(createLocationHookRouter(db));`.

Changes to `server/routes/run_routes.js`:

- `GET /api/runs/active`: respond with `{ ...run, gps_source: getGpsSourceMode(db) }`.
- `PATCH /api/runs/:id/state`: if `getGpsSourceMode(db) === 'shared'` and
  `req.user.role !== 'parent'`, copy the body without `last_lat`, `last_lng`, `last_gps_at`
  before calling `updateRunState`. Return payload unchanged.

**Reverse-proxy note:** with `AUTH_MODE=proxy|both` behind Authelia/Authentik, add a
reverse-proxy bypass rule for `/api/hooks/*`; document this in `README.md` and
`docs/device-setup.md` (the app's `authenticateRequest` does not block anonymous hook
requests; the proxy would).

## Client implementation

### New module `src/services/location_source.js` (pure helpers, no DOM)

```js
export const SHARED_POSITION_POLL_MS = 5000;
export const MAX_SHARED_FIX_AGE_MS = 120000;

// Accepts the /api/runs/active/position payload (or a run object with last_* fields).
// Returns { latitude, longitude, timestamp, source: 'shared' } or null when missing,
// invalid, stale (> MAX_SHARED_FIX_AGE_MS) or future-skewed (> 60 s ahead).
export function normalizeSharedFix(source, now = Date.now()) { ... }

// Decide the active source for a device. Returns 'shared' | 'local' | 'none'.
// - shared when gpsSource === 'shared', not demo, sharedFix is fresh, and not
//   (isParent beacon with fresh local fix)
// - otherwise local when localFix is fresh, otherwise none
export function resolveActiveSource({ gpsSource, sharedFix, localFix, isParent, now }) { ... }
```

- Add `./src/services/location_source.js` to `APP_SHELL` in `service-worker.js`.
- Unit-test these helpers in `tests/client/location_source.test.js` (fresh/stale shared
  fix, invalid payload, future skew, precedence matrix for device/parent/tablet).

### `src/services/run_sync.js`

- Import `SHARED_POSITION_POLL_MS` from `./location_source.js`.
- Extend `createRunSync(runId, opts)` options with `onPositionUpdated` (callback receiving
  the position payload) and optional `apiGetFn` injection (defaults to `apiGet`) to make
  polling unit-testable.
- Add `positionPollOnce()`: visibility-gated like `pollOnce()` (`document.visibilityState
  !== 'visible'` → skip); calls `apiGetFn('/api/runs/active/position')`; on success calls
  `onPositionUpdated(payload)`; on `err.status === 404` stops position polling; other
  errors are swallowed (transient, retry next tick).
- Add `startPositionPolling(intervalMs = SHARED_POSITION_POLL_MS)` (idempotent; call
  `positionPollOnce()` immediately then `setInterval`) and `stopPositionPolling()`; expose
  both on the returned object. Keep existing `startPolling` / `stopPolling` / 45 s full
  poll unchanged.
- Extend `tests/client/run_sync.test.js`: position polling calls the right URL, invokes
  `onPositionUpdated`, stops on 404, starts/stops cleanly, respects visibility (follow
  mocking patterns in `tests/client/location_service_v2.test.js`).

### `src/services/run_adapter.js`

- Add to the object returned by `normalizeRunToTripView`:
  `gpsSource: run.gps_source === 'shared' ? 'shared' : 'device'`.
- Add tests in `tests/client/run_adapter.test.js` for default `'device'` and `'shared'`
  mapping.

### `src/main.js` integration

Inside `runChildApp(options)`:

1. **State:** add closure vars `gpsSource` (initial from `normalized.gpsSource`),
   `lastSharedFix = null`, `lastLocalFix = null`, `isParentDevice = options.isParent === true`.
2. **`onPositionUpdated` (passed to `createRunSync` at creation):**
   - `lastSharedFix = normalizeSharedFix(payload)`.
   - If fresh, `gpsSource === 'shared'`, `!isDemoMode`, and not (parent with fresh local
     fix) → call `handleLocationUpdate({ latitude, longitude, timestamp, source:
     'shared' })` (use the helper `resolveActiveSource` for the decision).
   - Else if `gpsSource === 'shared'` and no fresh local fix → `setGpsWaiting(true)` with
     the shared text, and attempt `startDeadReckoning()` (existing function).
3. **`onRunUpdated` (45 s full poll):** refresh `gpsSource` from `updatedRun.gps_source`;
   when it becomes `'shared'` call `runSync.startPositionPolling()`, when it becomes
   `'device'` call `runSync.stopPositionPolling()` and clear `lastSharedFix`.
4. **Local geolocation callback** (the `startRealTracking(handleLocationUpdate, onError)`
   call inside `runChildApp`): replace the direct `handleLocationUpdate` callback with
   `onLocalFix(loc)`:
   - store `lastLocalFix = loc`;
   - if `isDemoMode` → existing demo behaviour;
   - if `gpsSource === 'device'` or `!isParentDevice &&` no fresh shared fix →
     `handleLocationUpdate({ ...loc, source: 'local' })`;
   - if `gpsSource === 'shared'` and `isParentDevice` (beacon) → `handleLocationUpdate({ ...loc, source: 'local' })`;
   - if `gpsSource === 'shared'` and child device with fresh shared fix → ignore the local
     fix for display.
   - In the error callback, when `gpsSource === 'shared'` and a fresh shared fix exists,
     do not show `#gps-error-overlay` for followers; instead keep following shared (and
     use the waiting bar when no source is available).
5. **`handleLocationUpdate` changes:**
   - Default `loc.source` to `'local'`.
   - The `runSync.syncRuntimeState({...})` call: when `loc.source === 'shared'`, send
     `{ progress, cur_leg, cur_stop }` only (omit `last_lat`, `last_lng`, `last_gps_at`);
     when `loc.source === 'local'`, keep the current full payload.
   - `runSync.checkDeviationAndReroute(...)` can run for both sources (unchanged).
   - `setGpsWaiting(false)` remains for any non-estimated accepted fix.
6. **Demo Mode:** `initMockTracking()` sets `isDemoMode = true`; `onPositionUpdated` and
   shared-follow checks must ignore shared fixes while `isDemoMode` (reload returns to
   shared following). No change to demo discovery/choice local-only behaviour.
7. **Waiting text:** `index.html` `#gps-status` currently has
   `<span>Waiting for GPS…</span>`. Give the span an id (e.g. `id="gps-status-text"`) or
   query it inside `setGpsWaiting`; set text to `"Waiting for shared GPS…"` when
   `gpsSource === 'shared'`, otherwise `"Waiting for GPS…"`. Keep the `Use Demo Mode`
   button unchanged.
8. **Startup:** after `runSync.startPolling()` in `runChildApp`, if
   `gpsSource === 'shared'` call `runSync.startPositionPolling()` (it fetches immediately).
9. No changes to the no-active-run path or parent/unauthenticated flows.

## Parent UI — Shared GPS / OwnTracks setup

New module `src/parent/gps_source_panel.js` (vanilla, no deps), rendered from
`src/parent/live_run_panel.js` (`renderLiveRunPanel`, in a new panel/section — e.g. after
the run actions, before or after Stops). Pattern to follow: `apiGet/apiPatch/apiPost` from
`../services/api_client.js`, `escapeHtml`/`errorText` from `../auth/auth_ui.js`; scoped
classes `.lvr-gps…` styled in `styles/parent.css`.

UI elements:

- Heading: "Shared GPS (parent phone)" + short explanation: tablet devices without GPS
  follow the position supplied by a parent phone; all devices switch to following it when
  enabled; falls back to device GPS if no fresh shared position exists.
- Mode control (`select` or toggle): `Device GPS (default)` / `Shared GPS from parent
  phone`. On change → `PATCH /api/settings/gps-source { mode }`; on success re-render;
  inline error on failure (`errorText`).
- When shared mode is available (always show token/URL section in shared mode):
  - Read-only input showing the full webhook URL:
    `${window.location.origin}${webhook_path}` (e.g.
    `https://van.example.com/api/hooks/owntracks/<token>`), plus a **Copy** button
    (`navigator.clipboard?.writeText`, fallback `input.select()` + `document.execCommand('copy')`).
  - **Rotate token** button → `POST /api/settings/gps-source/rotate-token`; re-render the
    URL; brief confirmation text.
  - Setup steps (concise): 1) Install OwnTracks on a parent's phone. 2) Preferences →
    Connection → Mode: HTTP. 3) Paste the URL above. 4) Start a trip run; the phone's
    location updates the run whenever OwnTracks reports a location. Note: the phone must
    reach the homelab over HTTPS (public reverse proxy or VPN); behind an auth proxy add a
    bypass for `/api/hooks/*`.
- Load settings with `GET /api/settings/gps-source` when the panel mounts; handle errors
  inline (do not break the rest of the live-run panel).
- Add `./src/parent/gps_source_panel.js` (and `./src/services/location_source.js`) to
  `APP_SHELL` in `service-worker.js`.
- Parent-only: the settings endpoints return 403 for children; the panel is only rendered
  in parent screens.

## Service worker / index.html

- `service-worker.js`: add the two new client modules to `APP_SHELL`:
  `./src/services/location_source.js`, `./src/parent/gps_source_panel.js`.
- `index.html`: optionally give `#gps-status` span an id for the waiting-text toggle (keep
  existing markup/classes).

## Documentation updates

- `docs/spec-api.md`:
  - Add the five new endpoints and the `gps_source` addition to `GET /api/runs/active`.
  - Document the `PATCH /api/runs/:id/state` shared-mode position-strip rule.
  - Document the OwnTracks webhook URL/payload (`_type: location`, `lat`, `lon`, `tst`,
    `acc`), responses (`200 []`, `401`, `429`), and that the token is parent-visible only.
- `docs/spec-db.md`: no schema change; add a note under §2/§4/invariants or a small
  `app_settings` note that key `gps_source` stores `{ mode, token, token_created_at,
  updated_at }` (alongside `theme`/`custom_themes`).
- `docs/device-setup.md`:
  - Replace the "U-006 is planned" bullet in §5 with a real section (e.g. new §4/§5
    "Shared GPS from a parent phone (OwnTracks)") covering: parent enables Shared GPS in
    the live-run panel; copy URL into OwnTracks (iOS/Android, HTTP mode); phone must reach
    homelab over HTTPS; keep battery optimization off for OwnTracks; what tablets do when
    shared GPS stops (dead-reckon → waiting); Demo Mode override; auth-proxy bypass note.
  - Mention in the iPad/Kindle sections that with Shared GPS enabled those devices no longer
    need their own location permission/GPS.
- `README.md`: add a short feature bullet/paragraph about shared GPS/OwnTracks and link
  the device setup guide; mention the reverse-proxy bypass for `/api/hooks/*`.
- `docs/upgrade-backlog.md`:
  - U-006 row → `planned`/`in progress`, link this plan doc, record locked decisions
    (precedence + 5 s polling), and note U-002/device-setup cross-refs.
- `docs/phase12-verification.md` (optional): add a shared-GPS scenario checkbox list, or
  note it is covered by the manual verification below.

## Automated test matrix (new/updated files)

All tests run with `npm test` (`node --test tests/server/*.test.js tests/shared/*.test.js
tests/client/*.test.js`). Follow existing patterns:

- `tests/server/gps_source_routes.test.js` (new, own `:memory:` DB via
  `openDb(':memory:')`/`migrate`, supertest, login helper):
  - default GET is `{ mode: 'device', webhook_path: '/api/hooks/owntracks/<hex>' }` and
    lazily creates a token; child GET/PATCH/rotate → 403.
  - PATCH `{ mode: 'shared' }` persists; invalid mode → 400 `field: 'mode'`; GET reflects
    it; `trip_runs` untouched.
  - rotate returns a new token different from the old one, old token no longer verifies.
  - `GET /api/runs/active/position` → 404 with no run; 401 unauthenticated; 200 shape
    `{ run_id, status, gps_source, last_lat, last_lng, last_gps_at, progress, cur_leg,
    cur_stop }`; reflects updates written by PATCH state/webhook.
- `tests/server/location_hook.test.js` (new):
  - bad/missing token → 401 (and no run state change).
  - valid token + OwnTracks location payload (`_type: 'location'`, `lat`, `lon`,
    `tst` epoch seconds, `acc`) with an active run → 200 `[]` and `trip_runs.last_lat/lng/
    last_gps_at` updated (ISO is `tst`-derived); when `route_geom` exists, progress set.
  - non-location `_type` (e.g. `cmd`, `transition`) → 200 `[]`, no change.
  - invalid coordinates / `acc > 10000` / missing `tst` → 200 `[]`, no change.
  - stale `tst` (older than stored `last_gps_at`) → 200 `[]`, `gps_ignored`, coords not
    rolled back.
  - no active/paused run (all ended) → 200 `[]`, no crash.
  - invalid JSON body → 400 (global error handler).
  - (if rate limiter added) burst beyond limit → 429.
- `tests/server/run_routes.test.js` (extend; beware shared state between tests — use a
  fresh `:memory:` DB per describe or reset the `gps_source` row after shared-mode tests):
  - `GET /api/runs/active` includes `gps_source: 'device'` by default and `'shared'` after
    enabling.
  - in shared mode, child PATCH `/api/runs/:id/state` with `last_lat/last_lng/last_gps_at`
    does not change stored position (200; progress/cur_leg still applied); parent PATCH
    still updates position; in device mode child PATCH still updates position.
- `tests/server/gps_source_service.test.js` (optional/if service helpers are tested
  directly): `computeRunProgress` nearest-point progress + leg/stop selection, empty
  `route_geom`, timestamp conversion, accuracy gate.
- `tests/client/location_source.test.js` (new): `normalizeSharedFix` (valid, missing
  lat/lng, stale > 120 s, future > 60 s, ISO parse failure); `resolveActiveSource`
  precedence matrix (device mode; shared + fresh; shared + stale; parent beacon with
  fresh local; child with both; demo).
- `tests/client/run_sync.test.js` (extend): position polling URL/behavior with injected
  `apiGetFn`; `onPositionUpdated` fired; 404 stops polling; `start/stop` idempotent.
- `tests/client/run_adapter.test.js` (extend): `gpsSource` mapping.
- `tests/server/service_worker_shell.test.js`: must still pass after adding the two new
  modules to `APP_SHELL` (the test checks shell entries; run it early after editing
  `service-worker.js`).

No test changes are needed for `docs/*`; do not add tests for docs-only commits.

## Implementation order (branch & commits)

Current working tree note: `main` has uncommitted doc edits (`docs/device-setup.md`,
`docs/upgrade-backlog.md`) plus this new plan doc. Options: commit the docs on `main`
first, or keep them and commit everything on the feature branch. Suggested flow:

```bash
# from /workspaces/van-explorer, main at 22c3761
git checkout -b feature/u-006-shared-gps
# (include pending doc edits in the first docs commit)
npm test   # baseline: 417 tests pass before changes
```

Suggested commit sequence (repo style is `feat(scope): summary` / `docs: ...`):

1. **`docs: add U-006 shared GPS implementation plan; record decisions`** — this plan doc,
   backlog U-006 progress decisions (precedence + 5 s polling), existing doc edits.
2. **`feat(server): add shared GPS settings service and parent settings API`** —
   `server/services/gps_source_service.js` (settings/token/mode parts),
   `server/routes/gps_source_routes.js` (settings endpoints), mount in `server/app.js`,
   `tests/server/gps_source_routes.test.js`.
3. **`feat(server): add OwnTracks location webhook and position endpoint`** —
   `applyOwnTracksLocation` + `computeRunProgress`, `server/routes/location_hook_routes.js`,
   `/api/runs/active/position`, `GET /api/runs/active` `gps_source` field,
   `PATCH /api/runs/:id/state` shared-mode position strip,
   `tests/server/location_hook.test.js`, `tests/server/run_routes.test.js` additions.
4. **`feat(client): add shared-position follow helpers and position polling`** —
   `src/services/location_source.js`, `src/services/run_sync.js` position polling,
   `src/services/run_adapter.js` `gpsSource`, `service-worker.js` APP_SHELL entry,
   `tests/client/location_source.test.js`, run_sync/run_adapter tests.
5. **`feat(child): follow shared GPS on child devices with beacon/fallback`** —
   `src/main.js` integration, `index.html` status text span, waiting/dead-reckon/demo
   handling; manual smoke check on the child view.
6. **`feat(parent): add shared GPS / OwnTracks setup panel`** —
   `src/parent/gps_source_panel.js`, hook into `live_run_panel.js`, `styles/parent.css`,
   `service-worker.js` APP_SHELL entry; manual check in parent UI.
7. **`docs: document shared GPS setup and update device guide/backlog`** —
   `docs/spec-api.md`, `docs/spec-db.md`, `docs/device-setup.md`, `README.md`,
   `docs/upgrade-backlog.md` (U-006 status/links), optional `phase12-verification.md`.
   (Docs-only: no tests required, but `npm test` should still pass before finishing.)

Run `npm test` after each code step (or at minimum after steps 2, 3, 4, 5, 6 and at the
end). Do not commit until its step's tests pass.

## Manual verification (after implementation)

Setup: homelab deployed over HTTPS (trusted cert) reachable from the test phone; at least
one parent account, two child accounts/devices (one with location denied = "tablet"); a
trip with stops/POIs and an active run.

1. **Default regression:** `gps_source.mode` unset/`device`. Existing child flow works
   unchanged (device GPS drives marker/dashboard, position PATCHes include `last_lat/lng`).
   Send a webhook location → `trip_runs.last_lat/lng` updates, but child devices do not
   follow it (mode is device).
2. **Parent UI:** open Parent Manager → live run panel (`#/parent/run`) → Shared GPS
   section loads; toggle to Shared GPS → persisted (reload shows shared); URL displays;
   Copy works; Rotate token changes the URL and the old URL returns 401. Child login
   cannot call the settings API (403).
3. **Phase A (beacon):** in shared mode, open Child View on a parent's GPS phone (beacon)
   and on a tablet with location denied/coarse. Tablet shows the van moving, dashboard
   updates within ~5 s, a nearby POI within its radius unlocks on tap, no waiting overlay.
4. **Phase B (OwnTracks):** install OwnTracks on the parent phone → HTTP mode → paste the
   webhook URL. With a run active, verify `trip_runs.last_lat/lng` updates when OwnTracks
   reports (use OwnTracks "Publish location" for an immediate test). Tablet follows within
   ~5 s while the app is not open on the parent phone. Close/kill OwnTracks → after the
   last fix ages past 120 s: dead-reckon (if speed known) then "Waiting for shared GPS…";
   do not stay stuck on a stale marker.
5. **Security/edge cases:** bad token → 401; non-location OwnTracks message / stale `tst`
   / `acc > 10000` → 200 `[]`, no position rollback; no active run → 200 `[]`; malformed
   JSON → 400; rotate then old token 401. In shared mode, a child-state PATCH containing
   position does not overwrite `last_lat/lng` (only progress/leg/stop applies).
6. **Fallbacks:** stop the shared source with a child device that has its own GPS → child
   falls back to local GPS display; Wi-Fi iPad stays on waiting with Demo Mode still
   working (local-only). Demo Mode overrides shared following until reload.
7. **Persistence/upgrade:** restart the server/container → `gps_source` setting and token
   survive (in `app_settings`); existing DB not migrated (no schema change); existing
   `/api/runs/active` consumers ignore the new `gps_source` field.
8. **Proxy note (if using Authelia/Authentik):** `/api/hooks/*` bypass documented and
   verified reachable from the phone without a proxy login.

## Risks / rollback

- **Risk:** follower devices calling `syncRuntimeState` with progress-only could race
  with webhook position updates; both are deterministic from the same shared fix, and
  position fields are stripped server-side for non-parents in shared mode. Tests cover
  the strip rule.
- **Risk:** OwnTracks sends other message types/fields not covered; adapter ignores
  unknown `_type` and optional fields safely (always 200 `[]` after token check).
- **Risk:** 5 s polling load — endpoint is a single `SELECT` from `trip_runs`; only
  active while shared mode is on; visibility-gated.
- **Rollback:** toggle mode back to `device` in the parent UI (no client uninstall needed;
  `gps_source.mode = 'device'` restores current behaviour because all changes are additive
  and default-off), or delete the `gps_source` row from `app_settings`. Code rollback:
  revert the branch; no migration to undo. Old clients work with new server (they ignore
  `gps_source`; server only strips position writes from children when mode is shared).
- **Reverse-proxy/auth:** if a proxy blocks anonymous paths and the bypass is forgotten,
  OwnTracks gets login HTML/401 — verify with curl first.

## Definition of done

- [ ] All decisions above implemented (shared-when-available precedence; 5 s position
      polling when shared mode configured; parent beacon + OwnTracks webhook).
- [ ] New endpoints/services/routes/client modules/tests added; `npm test` passes
      (including the service-worker shell test).
- [ ] Parent live-run panel includes Shared GPS toggle, URL/Copy, Rotate; child settings
      access 403.
- [ ] Manual verification list above executed on real devices, including a GPS-less
      tablet following a parent phone's shared position and OwnTracks HTTP mode.
- [ ] Docs updated: `spec-api.md`, `spec-db.md` (app_settings note), `device-setup.md`,
      `README.md`, `upgrade-backlog.md` (U-006 status + plan link), optional
      `phase12-verification.md`.
- [ ] All work committed on `feature/u-006-shared-gps`; no version/tag bump unless doing a
      release separately.

