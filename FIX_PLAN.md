# Van Explorer — Fix Plan (from `2026-12-16_AI_Review_Report.md`)

## How to use this plan

- Do the steps **in order** (they are dependency-ordered, broken-app-loading first). Each step is written as a self-contained prompt for a fresh chat on a small local model, so paste only that step's `Prompt (New Chat)` block.
- Every prompt names the exact files/line ranges to read, the exact change, what not to touch, then the verification commands and `npm test`.
- All tests currently pass (278 tests). Full suite: `npm test`. Single file: `node --test tests/<path>.test.js`. Server only: `npm run test:server`.
- Commit only after the **Manual check** passes. Diagnosis-only steps have `Commit: none`.
- Decisions already baked into the plan: single-family trusted-homelab deployment; hidden POIs are UI-hidden (data may be on device), every current-leg POI shows a marker (❓ until discovered, ⭐ after) and click-to-discover is gated by `unlock_radius_m` (tap out of range shows the locked card), no name before discovery, works offline; images require exactly one target; only one active run ever; `run_pois.status` `revealed` removed; proxy auth kept optional with local login default (both Authelia and Authentik headers); GPS loss = keep last position, dead-reckon only with a recent speed for max 300 s, never unlock discoveries from estimates, otherwise "Waiting for GPS", Demo Mode manual only; Photon (server-side, configurable URL) type-ahead suggestions + existing Nominatim search; OSM tiles kept, configurable URL + policy compliance; `SESSION_SECRET` claim removed because sessions are opaque DB tokens.
- Photon checked 2026-12-16 (https://photon.komoot.io/, https://github.com/komoot/photon `docs/api-v1.md`): endpoint `GET {base}?q=...&limit=&lang=&lat=&lon=`; response is GeoJSON `FeatureCollection`; `geometry.coordinates` is `[lng, lat]`; properties include `name`, `housenumber`, `street`, `postcode`, `city`, `district`, `county`, `state`, `country`, `countrycode`, `osm_id`, `osm_type`. Public demo server terms: okay for occasional searches, fair use, throttled under extensive use, no availability guarantee — self-host (jar/Docker + GraphHopper dump) for heavy use, hence `PHOTON_URL` must be configurable.
- OSM tile policy checked 2026-12-16 (https://operations.osmfoundation.org/policies/tiles/): use exactly `https://tile.openstreetmap.org/{z}/{x}/{y}.png` (no `{s}` subdomains), visible attribution "© OpenStreetMap contributors", do not send no-cache headers, honour HTTP caching headers (≥7 days if unreadable), no bulk/offline tile downloading or prefetching, send a valid Referer (current `strict-origin-when-cross-origin` is acceptable) and do not hard-code the URL (make it configurable).

## Verification notes (checked against current code)

- **1.1 confirmed.** `server/app.js` static mounts (`/`, `/src`, `/styles`, `/service-worker.js`) have no `/shared`, while `src/services/deviation_detector.js:5` imports `../../shared/geo_utils.js`; `Dockerfile:22` already copies `shared/`.
- **1.2 confirmed.** `src/services/api_client.js:48-57` sets `Content-Type: application/json` whenever `json && hasBody`; `upload()`/`request(..., { multipart: true })` leaves `json` default `true`, so multipart uploads carry a JSON Content-Type and `express.json()` returns `400 {"error":"invalid","field":"body"}` before multer. The uncommitted edit in `server/app.js` (`urlencoded` with a custom `type`) is a no-op for multipart and must be reverted. The `unpkg …/leaflet.js.map` CSP console message is a browser DevTools source-map fetch blocked by `connect-src 'self'`; it is harmless and unrelated to the 400.
- **1.2 (image-by-URL symptom) unconfirmed.** Server side is covered by `tests/server/image_routes.test.js` (201 registration, 302 redirect). Code shows two real risks: CSP `img-src` has no `http:`, and the production service worker's `cacheFirst` caches `/api/images/*` with no `try/catch` around `cache.put` and follows 302 redirects. **First step is a browser diagnosis (Step 4)**, then Steps 25/49 harden it.
- **2.1 confirmed** but **intentional**: single-family trusted deployment (user decision). No owner scoping added; docs/tests must stop claiming isolation (Step 66, 68, and one test rename in Step 62).
- **2.2 confirmed.** `server/services/route_service.js:116` throws `forbidden('owner')` for any caller that is not the run's `user_id`; `run_route_refresh.test.js` uses a stub that ignores `callerId`.
- **2.3 confirmed.** `server/middleware/auth.js:95-104` auto-provisions with `username: remoteUser`, so a local account with that username throws `DUPLICATE_USERNAME` (500); role is set once and never synced; only `Remote-*` headers are read. `docker-compose.yml:11-12` publishes `3000:3000` (docs note only; no code change).
- **2.4 confirmed.** `SESSION_SECRET` signs nothing (`cookieParser(secret)` unused, `req.cookies.van_session`), sessions are DB rows and survive restarts; cookie has no `secure`/`maxAge`; no login throttle; no expired-session cleanup; `verifyPassword` can throw `RangeError`.
- **2.5 confirmed.** `assertImageTargetOwner` returns on zero targets while `0001_init.sql:106-110` allows `<= 1`; sharp errors bubble to 500; `saveExternalImage` accepts `http:`; trip delete leaves `images` rows (FK `SET NULL`) and files. **Important consequence:** enforcing exactly one target in the CHECK requires changing the target FKs from `ON DELETE SET NULL` to `ON DELETE CASCADE` (otherwise deleting a stop would violate the CHECK), via a table rebuild.
- **2.6 confirmed.** CSP lacks `object-src`, `base-uri`, `frame-ancestors`, `form-action`. `polyline-encoded` is loaded from jsDelivr but only used by unused `drawRoute` (`src/services/map_service.js:291-313`) → remove it (Step 59). SRI/vendoring Leaflet is **not planned** (would require serving `node_modules`/vendored files; noted as residual risk).
- **3.1 confirmed** and changed by decision: the client receives full POI data (UI hides it; trusted family app), discovery is tap-based within `unlock_radius_m`, no proximity toast, no image/name/details before discovery. **Marker visibility (revised 2026-12-16):** every POI on the current leg always shows — a generic ❓ "undiscoverable" mystery marker until discovered (tap shows the locked card; tap while in range unlocks and records the discovery), ⭐ once discovered — regardless of distance. Step 10's earlier "marker only in range" wording is superseded; `refreshPoiMarkers` implements the always-show rule and `tests/client/map_service_pois.test.js` guards it.
- **3.2 confirmed.** `location_card.js` and the dashboard in `main.js` interpolate server data into `innerHTML`.
- **3.3 confirmed.** `location_card.js:10-22` and `discovery_service.js:5-17` use `0.03°`/`0.18°` boxes; `shared/geo_utils.js` is unused on the client.
- **4.1 confirmed.** `map_service.js:199-205` has its own `onDiscover` closure and ignores the parameter; tapping a POI marker never calls `runSync.sendDiscovery`.
- **4.2 confirmed.** `live_run_panel.js:32` `Math.round(run.progress)` on a 0..1 value.
- **4.3 confirmed.** `live_run_panel.js:169-186` adds a container click listener on every re-render.
- **4.4 confirmed.** `run_routes.js:209-216` passes a 6th `remainingStops` argument, `route_service.js:114` accepts 5 params and re-queries one leg with no status filter; `run_routes.js:167` only checks finiteness.

- **4.5 confirmed.** `run_state_repository.js` add/update edits are unvalidated (bogus `leg_id` → FK 500; `lat:'abc'` stored); `cur_leg`/`cur_stop` unchecked.
- **4.6 confirmed.** `main.js:529-537` synthesizes `timestamp: now`; `handleLocationUpdate` PATCHes it as `last_gps_at`; no 300 s cap; transient GPS error auto-falls back to `initMockTracking()`.
- **4.7 confirmed** and decided: one active run ever → end all active/paused runs on start.
- **4.8 confirmed.** `APP_SHELL` lacks `./shared/geo_utils.js`, `./src/services/theme_client.js`, `./src/parent/theme_editor.js`; image cache never cleared; `cache.put` unguarded; `/service-worker.js` served without `Cache-Control: no-cache`; IndexedDB cache/outbox never cleared on logout.
- **4.9 confirmed** except: `run_routes.js` `client_mutation_id` pre-check is fine (no fix). Planned: trip editor `sort_order:null`; time-ref duplicate listener; live-run stop order/leg selector/no picker; malformed hash in `verifyPassword`; misleading "Reset Trip" (`localStorage.clear()`); `location_card` `isStop` check; `drawLegMarkers` undeclared vars/unused helpers; dead legacy modules + debug logs; `renderNoActiveRun` parent button; `crypto.randomUUID` in insecure contexts; Nominatim UA contact. **Not planned:** per-parent upload quota/count (residual risk).
- **Known bug 1 (refresh) partially confirmed:** top-level Trip Editor is hash-routed in HEAD (`app_bootstrap.js:108-116,181-193`); the remaining gap is DOM-only sub-form state and no `beforeunload` guard. Diagnosis first (Step 5).
- **Known bug 2 confirmed:** `map_picker.js` has explicit Search only; no type-ahead and no picker in the live-run "Add Unplanned Stop" form.
- **Known bug 3 confirmed by code/CSS:** `.pe-add` (`parent.css:586-593`) has the same `#f8fafb`/dashed look as cards (`984-990`, `1069-1074`), no form heading, toggle label never changes, no scroll-into-view, no Stops/POIs section headings.
- **Known bug 4 confirmed** = Finding 1.2 (Step 3).
- **Test-suite issues confirmed:** missing `});` at `tests/client/sync_service.test.js:71-78` and `tests/server/trip_routes.test.js:226-229`; legacy root Jest tests are not in `npm test` and import non-existent default exports.

## Step checklist

**A. App loading, upload, diagnostics**
- [x] Step 1: Mount `/shared` static files (1.1)
- [x] Step 2: Complete the service-worker `APP_SHELL` (1.1, 4.8)
- [x] Step 3: Fix multipart upload `Content-Type`; revert no-op urlencoded edit (1.2, KB4)
- [x] Step 4: Diagnosis — image-by-URL display in the browser (1.2)
- [x] Step 5: Diagnosis — refresh behaviour in the trip editor (KB1)
- [x] Step 6: `beforeunload` unsaved-changes guard in trip editor (KB1)

**B. Hidden POIs, discovery, child UI**
- [x] Step 7: Send full POI data for hidden run POIs (3.1)
- [x] Step 8: Add `isPoiWithinUnlockRadius` helper + tests (3.3, 3.1, 4.6)
- [x] Step 9: Tag stops/POIs with `kind` in run adapter (4.9)
- [x] Step 10: POI markers for the whole current leg (❓ undiscovered / ⭐ discovered); click → `onDiscover` (3.1, 4.1, 3.3) — marker visibility revised: always shown, distance gates only discovery
- [x] Step 11: Refresh POI markers on location updates; remove proximity toast (3.1, 4.1)
- [x] Step 12: Location card radius unlock, kind check, hide image while locked (3.3, 3.1, 4.9)
- [ ] Step 13: Location card HTML escaping + tests (3.2)
- [ ] Step 14: Dashboard HTML escaping (3.2)
- [ ] Step 15: Remove misleading "Reset Trip" button (4.9)

**C. Auth, proxy, sessions**
- [ ] Step 16: Allow children to trigger route refresh (2.2)
- [ ] Step 17: Proxy auth username adoption + role sync (2.3)
- [ ] Step 18: Proxy auth Authentik header aliases (2.3)
- [ ] Step 19: `verifyPassword` malformed hash guard (2.4)
- [ ] Step 20: Session cookie flags + expired-session purge (2.4)
- [ ] Step 21: Login throttling + client message (2.4)
- [ ] Step 22: Remove unused `SESSION_SECRET` signing (2.4, 5.1)

**D. Images & migrations**
- [ ] Step 23: Enforce exactly one image target (2.5, 5.3)
- [ ] Step 24: Upload decode failures → 400 (2.5)
- [ ] Step 25: External image URLs https-only (2.5)
- [ ] Step 26: Diagnosis — zero-target image rows in live DB (2.5, 5.3)
- [ ] Step 27: Migrations run with FK enforcement off (2.5, 5.10)
- [ ] Step 28: Migration 0004 — images CHECK = 1 + cascading targets (2.5, 5.3)
- [ ] Step 29: Trip deletion removes image files (2.5)
- [ ] Step 30: Migration 0005 — drop `revealed` status (5.10)

**E. CSP, live run, routing, run validation**
- [ ] Step 31: CSP hardening directives + test (2.6)
- [ ] Step 32: Live-run progress ×100 (4.2)
- [ ] Step 33: Live-run stop duplicate listeners (4.3)
- [ ] Step 34: Live-run stop list keeps leg order (4.9)
- [ ] Step 35: Live-run add-stop leg selector (4.9)
- [ ] Step 36: Route service uses remaining stops + tests (4.4)
- [ ] Step 37: Route endpoint coordinate ranges (4.4)
- [ ] Step 38: `updateRunLifecycle` validation + tests (4.5)
- [ ] Step 39: `updateRunState` cur_leg/cur_stop validation + tests (4.5)
- [ ] Step 40: Only one active run at a time (4.7)

**F. GPS, offline, logout, misc**
- [ ] Step 41: Dead reckoning estimates, 300 s cap, no fake GPS sync (4.6)
- [ ] Step 42: "Waiting for GPS" + manual-only Demo Mode (4.6)
- [ ] Step 43: `run_sync` mutation-id fallback + test (4.9, 5.8)
- [ ] Step 44: Parent "Open Parent Manager" in no-active-run card (4.9)
- [ ] Step 45: Trip editor omits empty `sort_order` (4.9)
- [ ] Step 46: Time-ref editor duplicate listener (4.9)
- [ ] Step 47: `offline_store.clearAll()` + test (4.8)
- [ ] Step 48: Logout clears cached run/outbox and cached images (4.8)
- [ ] Step 49: Service worker images network-first/cache-fallback (4.8, 1.2)
- [ ] Step 50: `/service-worker.js` `Cache-Control: no-cache` (4.8)

**G. Address search (Photon) & OSM tiles**
- [ ] Step 51: Photon suggestions service + endpoint + tests (KB2)
- [ ] Step 52: `apiGet` AbortSignal support + test (KB2)
- [ ] Step 53: `address_search.js` helper + tests (KB2)
- [ ] Step 54: Map picker type-ahead (KB2)
- [ ] Step 55: Live-run unplanned stop address search + map picker (KB2, 4.9)
- [ ] Step 56: Configurable tile URL — server config + `/api/config` (5.9)
- [ ] Step 57: Configurable tile URL — client + canonical URL (5.9)
- [ ] Step 58: Configurable geocode User-Agent (4.9)

**H. Cleanup & tests**
- [ ] Step 59: Remove Polyline CDN script and unused route helpers (2.6, 4.9)
- [ ] Step 60: Remove debug logs and hard-coded debug block (4.9)
- [ ] Step 61: Remove legacy modules and Jest remnants (4.9, 5.5)
- [ ] Step 62: Fix missing `});` in two test files; rename trip-list test (7, 2.1)

**I. Parent editor UX (known bug 3)**
- [ ] Step 63: Stop editor form heading/toggle/scroll (KB3)
- [ ] Step 64: POI editor form heading/toggle/scroll (KB3)
- [ ] Step 65: Stops/POIs section headings + distinct add-panel CSS (KB3)

**J. Documentation**
- [ ] Step 66: Single-family security contract docs (5.2, 2.1)
- [ ] Step 67: README config, auth/proxy, tiles, structure (2.3, 5.1, 5.4, 5.6, 5.9)
- [ ] Step 68: API spec updates (5.4, 5.3, 2.1, 5.1)
- [ ] Step 69: DB spec updates (5.3, 5.5, 5.6, 5.10)
- [ ] Step 70: Architecture, build plan, Phase 12 verification (5.2, 5.7, 5.9, 4.6, 2.3)

## A. App loading, upload, diagnostics

### Step 1: Mount `/shared` static files (1.1)
Depends on: none
Commit: fix(server): serve the shared directory so the child app loads

Prompt (New Chat):
```text
In the repo at /workspaces/van-explorer, fix the 404 on /shared/geo_utils.js which stops the child app from booting.

Read server/app.js lines 145-160 (the "static front end" block) and tests/server/static.test.js (whole file).

Change server/app.js only: in the static front end block, after the `app.use('/styles', ...)` line, add:
  app.use('/shared', express.static(path.join(projectRoot, 'shared'), { index: false }));
Update the surrounding comment so it lists shared/ as served. Do not touch any other route, middleware or CSP.

Change tests/server/static.test.js: add a test that GET /shared/geo_utils.js returns 200, has a javascript content-type, and whose text includes `export function haversineMeters`. Do not touch the existing tests.

Verify with:
node --test tests/server/static.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: run `npm run dev:server`, open `http://localhost:3000/shared/geo_utils.js` (200 JS), log in as a child account and confirm Child View loads instead of bouncing to the login screen.

### Step 2: Complete the service-worker `APP_SHELL` (1.1, 4.8)
Depends on: Step 1
Commit: fix(sw): precache shared geo utils, theme client and theme editor

Prompt (New Chat):
```text
In /workspaces/van-explorer the production service worker precache list APP_SHELL is missing three modules that the app statically imports: ./shared/geo_utils.js, ./src/services/theme_client.js, ./src/parent/theme_editor.js.

Read service-worker.js lines 18-60 (CACHE_NAME and APP_SHELL).

Change service-worker.js only: add exactly these three entries to APP_SHELL (keep the existing single-quoted './...' style and order by path):
  './shared/geo_utils.js',
  './src/parent/theme_editor.js',
  './src/services/theme_client.js',
Do not modify CACHE_NAME or any caching/fetch logic.

Create tests/server/service_worker_shell.test.js using node:test and node:assert/strict: read service-worker.js with node:fs, extract the text between `const APP_SHELL = [` and `];`, collect all './...' quoted paths, assert each path (treating './' as index.html) exists under the project root using fs.existsSync, and assert the array includes './shared/geo_utils.js', './src/parent/theme_editor.js' and './src/services/theme_client.js'.

Verify with:
node --test tests/server/service_worker_shell.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: `npm run build`, run with `NODE_ENV=production`, load the app once, then in DevTools → Application → Cache Storage confirm the three new entries; set Network to Offline and reload the child view — it must still boot.

### Step 3: Fix multipart upload `Content-Type`; revert no-op urlencoded edit (1.2, KB4)
Depends on: none
Commit: fix(client): stop sending JSON content type on multipart uploads

Prompt (New Chat):
```text
In /workspaces/van-explorer, POST /api/images from the image picker always fails with 400 {"error":"invalid","field":"body"} because api_client sends Content-Type: application/json with a FormData body.

Read src/services/api_client.js lines 48-108 and 114-160; server/app.js lines 90-112.

Change src/services/api_client.js:
1. buildHeaders currently takes (store, { json, hasBody } = {}). Change it to (store, { json, hasBody, multipart } = {}) and set headers['Content-Type'] = 'application/json' only when `json && hasBody && !multipart`.
2. In request(), pass multipart into buildHeaders: buildHeaders(store, { json, hasBody: body != null, multipart }).
Keep everything else (token handling, multipart body, error handling) unchanged.

Change server/app.js: the current uncommitted urlencoded parser with a custom `type` function (and the 3 comment lines above express.json) is a no-op. Restore the original single line:
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
and remove the added comment block. Do not touch anything else in server/app.js.

Create tests/client/api_client.test.js (node:test + node:assert/strict). It must stub globalThis.fetch (restore it in finally) and assert:
- apiUpload('/api/images', new FormData()) sends a request whose options.headers has NO 'Content-Type' key, and options.body is the FormData instance;
- apiPost('/api/images', { ext_url: 'https://example.com/a.jpg' }) sets Content-Type 'application/json'.
Use a fake response object: { ok: true, status: 201, headers: { get: () => 'application/json' }, text: async () => '{"image_id":1}' }.

Verify with:
node --test tests/client/api_client.test.js tests/server/image_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: start the server, open a trip editor POI, upload a PNG file in the image picker — the thumbnail appears and DevTools Network shows POST /api/images → 201 (no 400).

### Step 4: Diagnosis — image-by-URL display in the browser (1.2)
Depends on: Step 3
Commit: none

Prompt (New Chat):
```text
This is a diagnosis-only task in /workspaces/van-explorer. Do not change any file.

Read src/parent/image_picker.js lines 28-91 and src/ui/location_card.js lines 1-60 to understand the image-by-URL flow (POST /api/images with ext_url, GET /api/images/:id 302 redirect).

Then give the user exact browser steps (they will run them) to reproduce adding an image by URL to a POI (https:// and http:// URLs) with DevTools open, recording: the inline error text, the POST /api/images status/body, the GET /api/images/:id status (302? CSP img-src violation? blocked host?), any service-worker cache.put error in the console, and whether NODE_ENV=production changes the result.

Write a short findings summary: which failure modes are confirmed and which code areas they implicate (CSP img-src in server/app.js, saveExternalImage in server/services/image_service.js, cacheFirst in service-worker.js). Do not edit anything.

Verify with:
git status --short
then finish and summarize. Do not commit.
```
Manual check: run the browser steps the prompt describes; save the console/Network notes (needed before Step 25/49 are judged complete).

### Step 5: Diagnosis — refresh behaviour in the trip editor (KB1)
Depends on: none
Commit: none

Prompt (New Chat):
```text
This is a diagnosis-only task in /workspaces/van-explorer. Do not change any file.

Read src/app_bootstrap.js lines 100-210 (parseHash, navigate, renderRoute, enterChildView) and src/parent/trip_editor.js lines 165-205 and 226-302.

Explain what happens on reload for these URLs and give the user exact browser steps to verify each as a parent account: `#/parent/trips/1` (does the editor reopen?), `#/parent/trips/1/` (trailing slash) and `#/parent/trips/1?x=1` (query), plus refreshing while an Add/Edit Stop or POI form is open and after editing trip name without saving.

Summarize which of these reload to the trip list, which keep the editor but lose the open sub-form/unsaved fields, and whether a stale service-worker cache could be involved. Do not edit anything.

Verify with:
git status --short
then finish and summarize. Do not commit.
```
Manual check: test the URLs listed and record the result; only proceed to add a guard if the diagnosis matches "editor reopens but sub-form/dirty fields are lost".

### Step 6: `beforeunload` unsaved-changes guard in the trip editor (KB1)
Depends on: Step 5
Commit: fix(parent): warn before leaving the trip editor with unsaved changes

Prompt (New Chat):
```text
In /workspaces/van-explorer, the trip editor keeps dirty trip-metadata edits in DOM state and there is no browser unload warning.

Read src/parent/trip_editor.js lines 40-60 (arguments), 123-170 (isDirty, applyTrip, backButton handler) and 185-224 (form submit).

Change src/parent/trip_editor.js only:
1. Inside renderTripEditor, after the existing `let saveStatusTimer = null;` state, add a `beforeUnloadHandler` function: if `isDirty()` is true, call `event.preventDefault()` and set `event.returnValue = ''`.
2. Register it with `window.addEventListener('beforeunload', beforeUnloadHandler)` once per render (do not register it elsewhere).
3. In the `backButton` click handler, remove the listener (`window.removeEventListener('beforeunload', beforeUnloadHandler)`) right before calling `onBack()` (after the confirm check passes).
Keep all existing behavior and markup unchanged.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: as a parent open a trip editor, edit the Name field, press F5 → browser shows the leave-page confirmation; with no edits, F5 reloads without a prompt; edit then click Back, accept the confirm, then navigate/reload → no unexpected prompt.

## B. Hidden POIs, discovery, child UI

### Step 7: Send full POI data for hidden run POIs (3.1)
Depends on: none
Commit: feat(runs): include hidden POI details in the active run payload

Prompt (New Chat):
```text
In /workspaces/van-explorer, hidden POI names/details must be hidden only in the UI (trusted single-family app), so the server should stop stripping them; the browser can then reveal a POI instantly (including offline) when the child taps it.

Read server/repositories/run_repository.js lines 94-142 (getActiveRunHydrated); tests/server/run_repository.test.js lines 96-115; tests/server/run_routes.test.js lines 81-95 and 141-153.

Change server/repositories/run_repository.js: in getActiveRunHydrated remove the loop that does `if (poi.status === 'hidden') { delete poi.description; delete poi.trivia; }`, and update the function's doc comment (lines 94-101) to say POIs are returned in full (UI hiding is a client concern). Keep the query order and the rest of the function unchanged.

Update tests/server/run_repository.test.js: rename the test that expected omission and assert that while status is 'hidden' hydrated.pois[0].description === 'A lighthouse' and .trivia === 'Built in 1890', and that they are still present after setting status 'discovered'.
Update tests/server/run_routes.test.js: in the first `child reads the active run...` test, expect description 'A lighthouse' and trivia 'Built in 1890' on the hidden POI (rename the test to say hidden POI data is included, UI hides it). Do not change other assertions.

Verify with:
node --test tests/server/run_repository.test.js tests/server/run_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: none beyond the tests (`GET /api/runs/active` as child now returns POI description/trivia; no UI change yet).

### Step 8: Add `isPoiWithinUnlockRadius` helper + tests (3.3, 3.1, 4.6)
Depends on: Step 1
Commit: feat(client): add distance-based POI unlock radius helper

Prompt (New Chat):
```text
In /workspaces/van-explorer, the client uses hard-coded latitude/longitude boxes to decide POI proximity. Add a haversine-based helper using the shared geo utils and the POI's unlock_radius_m.

Read src/services/discovery_service.js (whole file, 19 lines) and shared/geo_utils.js lines 1-30.

Change src/services/discovery_service.js:
1. Add `import { haversineMeters } from '../../shared/geo_utils.js';` at the top.
2. Add `const DEFAULT_UNLOCK_RADIUS_M = 500;` (not exported).
3. Add and export `function isPoiWithinUnlockRadius(poi, location)`:
   - return false if !poi or !location, or if `location.estimated === true`;
   - read location coords from `location.latitude/longitude` (fallback `location.lat/lng`);
   - read POI coords from `poi.location.latitude/longitude` (fallback `poi.location.lat/lng`, then `poi.lat/lng`);
   - return false if any coord is not a finite number;
   - radius = (Number.isInteger(poi.unlock_radius_m) && poi.unlock_radius_m > 0) ? poi.unlock_radius_m : DEFAULT_UNLOCK_RADIUS_M;
   - return `haversineMeters(locLat, locLng, poiLat, poiLng) <= radius`.
Keep the existing `checkDiscoveries` export untouched (it is removed in a later step).

Create tests/client/discovery_service.test.js (node:test + node:assert/strict) importing isPoiWithinUnlockRadius:
- POI at {location:{latitude:40,longitude:-74}, unlock_radius_m:500}: true for {latitude:40.001,longitude:-74}, false for {latitude:40.01,longitude:-74}.
- default radius 500 when unlock_radius_m missing: true at 40.003, false at 40.01.
- custom unlock_radius_m 100 rejects {latitude:40.001,longitude:-74}.
- {latitude:40.001,longitude:-74,estimated:true} returns false.
- null/undefined location returns false; POI with top-level lat/lng works.

Verify with:
node --test tests/client/discovery_service.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: none beyond tests.

### Step 9: Tag stops/POIs with `kind` in run adapter (4.9)
Depends on: none
Commit: refactor(client): tag adapted stops and POIs with an explicit kind

Prompt (New Chat):
```text
In /workspaces/van-explorer, location_card.js guesses whether an item is a stop from `poi.type !== undefined`, which a POI could accidentally satisfy. Tag adapted items explicitly.

Read src/services/run_adapter.js lines 95-130 (normalizeRunToTripView stop and POI mapping).

Change src/services/run_adapter.js only:
- In the `stops` mapping object literal add `kind: 'stop',`.
- In the `pois` mapping object literal add `kind: 'poi',`.
Do not change any other field, decode logic or caching.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: load the child view and confirm stops and POIs still render normally.

### Step 10: POI markers for the whole current leg; click → `onDiscover` (3.1, 4.1, 3.3)
Depends on: Steps 8, 9
Commit: fix(map): show every current-leg POI marker and route discovery through onDiscover

Prompt (New Chat):
```text
In /workspaces/van-explorer, undiscovered POI markers are always shown on the current leg, and the marker click handler ignores the onDiscover argument (it never syncs the discovery to the server). Change map_service.js so every POI on the current leg shows a marker (❓ while undiscovered, ⭐ once discovered) regardless of distance, and clicking calls the supplied onDiscover (the location card gates the actual discovery by distance).

Read src/services/map_service.js whole file (326 lines) and src/services/discovery_service.js.

Change src/services/map_service.js:
1. Add two local helpers: discoveredIcon() returning L.divIcon({ className: 'discovered-poi-icon', html: '⭐', iconSize: [60, 60], iconAnchor: [30, 30] }) and mysteryIcon() returning L.divIcon({ className: 'mystery-icon', html: '❓', iconSize: [60, 60], iconAnchor: [30, 30] }).
2. Add and export `refreshPoiMarkers(map, data, legIndex, discoveredIds, userChoices = {}, currentLocation = null, onDiscover = null, onSelectChoice = null)`:
   - return early if !map || !data; leg = data.trip?.legs?.[legIndex]; return if !leg.
   - `wanted = new Set()`; loop over (leg.poiIds || []): poi = data.pois.find(p => p.id === poiId); skip if !poi || !poi.location; isDiscovered = discoveredIds.has(poi.id); add String(poi.id) to wanted.
   - if a marker already exists in poiMarkers[poi.id]: if isDiscovered call marker.setIcon(discoveredIcon()); if (!map.hasLayer(marker)) marker.addTo(map); then continue.
   - otherwise create `L.marker([poi.location.latitude, poi.location.longitude], isDiscovered ? { icon: discoveredIcon() } : { icon: mysteryIcon(), title: 'Mystery Spot' }).addTo(map)` (never put poi.name in title), attach click handler that calls `showLocationCard(poi, discoveredIds, userChoices, currentVanCoords, onDiscover, onSelectChoice)`, store in poiMarkers[poi.id] and push into markers.
   - after the loop, for every key of Object.keys(poiMarkers) not in wanted: remove the layer if map.hasLayer, delete poiMarkers[key], and drop it from the markers array.
3. In updateMapView, replace the whole "Add POI markers for current leg" block (currently lines 174-209, inside `if (leg.poiIds) { ... }`) with one call:
   refreshPoiMarkers(map, data, legIndex, discoveredIds, userChoices, currentLocation ?? currentVanCoords, onDiscover, onSelectChoice);
4. In markAsDiscovered use discoveredIcon().
Do NOT change stop markers, ghost route, leg polyline, fitBounds, updateVanMarker, drawLegMarkers, drawLegRoute, drawRoute or exports other than adding refreshPoiMarkers.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: child view shows a ❓ marker for every POI on the current leg however far away (no name in the tooltip), ⭐ for discovered ones; tap a far-away ❓ → locked "Mystery Spot" card, nothing revealed, no discovery POST; move within `unlock_radius_m` (or temporarily set a large radius) and tap → card reveals name/details, a POST `/api/runs/:id/discoveries` appears in DevTools Network and the marker turns ⭐.

> **Revision note (2026-12-16):** an earlier version of this step hid undiscovered markers until the van was within `unlock_radius_m`. That was superseded: every current-leg POI always shows (❓ undiscoverable until discovered, ⭐ after). `tests/client/map_service_pois.test.js` guards this visibility contract.

### Step 11: Refresh POI markers on location updates; remove proximity toast (3.1, 4.1)
Depends on: Step 10
Commit: fix(child): refresh POI markers while moving and remove name-revealing proximity toast

Prompt (New Chat):
```text
In /workspaces/van-explorer the child view only re-renders POI markers on leg change/route update, and it shows a toast with the POI name when merely nearby. Discovery must now happen only by tapping a marker in range, with no name shown earlier.

Read src/main.js lines 1-72 (imports, handlePoiDiscovery, showDiscoveryToast), lines 316-503 (handleLocationUpdate; note setCurrentVanCoords at ~388, the leg-change block ~405-413, and the "Check discoveries" block ~485-493), lines 595-602 (reset button handler); src/services/discovery_service.js (whole file).

Change src/services/discovery_service.js: delete the exported `checkDiscoveries` function (keep the haversine import, DEFAULT_UNLOCK_RADIUS_M and isPoiWithinUnlockRadius).

Change src/main.js:
1. On line 1's import from './services/map_service.js' add `refreshPoiMarkers` to the destructured imports. Remove the `import { checkDiscoveries } from './services/discovery_service.js';` line.
2. Remove `const notifiedNearbyIds = new Set();` (~line 28), the whole `showDiscoveryToast` function (~lines 64-72), and the `notifiedNearbyIds.clear();` line in the reset button handler (leave the rest of that handler).
3. In handleLocationUpdate, immediately after the `if (newLegIdx !== currentLegIndex) { ... }` block ends (~line 413), add:
   if (map) { refreshPoiMarkers(map, data, currentLegIndex, discoveredIds, userChoices, loc, handlePoiDiscovery, onSelectChoice); }
4. Delete the whole "Check discoveries" block (~lines 485-493) that calls checkDiscoveries.
Do not change the debug console.logs, kings-island block, dead reckoning, GPS handlers or dashboard markup (other steps handle those).

Verify with:
node --test tests/client/discovery_service.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: child view shows ❓ markers for every POI on the current leg however far away (marker visibility does not depend on proximity; only the tap-to-discover outcome does); no "NEW DISCOVERY" toast ever appears; moving within `unlock_radius_m` and tapping records the discovery and it survives a reload (server `run_pois.status = discovered`).

### Step 12: Location card radius unlock, kind check, hide image while locked (3.3, 3.1, 4.9)
Depends on: Steps 8, 9
Commit: fix(child): unlock POIs by distance and keep locked POIs generic

Prompt (New Chat):
```text
In /workspaces/van-explorer, showLocationCard uses degree boxes, guesses stop-vs-POI from poi.type, and shows the POI's server image while still locked.

Read src/ui/location_card.js lines 1-60 and 163-200; src/services/discovery_service.js.

Change src/ui/location_card.js:
1. Add `import { isPoiWithinUnlockRadius } from '../services/discovery_service.js';` at the top.
2. Replace `const isStop = poi.type !== undefined;` with `const isStop = poi.kind === 'stop';` (only items explicitly tagged as stops by the run adapter bypass the lock; anything else is a POI).
3. Replace the whole tap-to-unlock block (lines 9-22, using dLat/dLng and radiusUnlock and console.log) with:
     if (isLocked && currentLocation && poi.location && isPoiWithinUnlockRadius(poi, currentLocation)) {
         isLocked = false;
         if (typeof onDiscover === 'function') {
             onDiscover(poi);
         }
     }
4. Change the first photos branch so the server image renders only when unlocked: `if (!isLocked && poi.image_id != null && poi.image_id !== '') { ... }`. Leave the legacy photoUrls branch as is.
Do NOT change innerHTML escaping yet (handled later), and keep the choice button code unchanged.

Create tests/client/location_card_render.test.js (node:test + node:assert/strict). Use a fake card object { innerHTML: '', style: {}, querySelectorAll: () => [], querySelector: () => null } and set globalThis.document = { getElementById: (id) => (id === 'location-card' ? card : null) } inside a try/finally that restores the previous value. Tests (import showLocationCard from '../../src/ui/location_card.js'):
1. POI { id: 1, kind: 'poi', name: 'Lighthouse', description: 'A lighthouse', image_id: 9, location: { latitude: 40, longitude: -74 }, unlock_radius_m: 500 } with new Set() and location { latitude: 40.001, longitude: -74 }: onDiscover is called with the poi; card.innerHTML includes 'Lighthouse' and '/api/images/9'.
2. Same POI with location { latitude: 40.1, longitude: -74 }: onDiscover NOT called; innerHTML does NOT include 'Lighthouse' and does NOT include '/api/images/9'.
3. Same POI with location { latitude: 40.001, longitude: -74, estimated: true }: onDiscover NOT called.
4. POI without `kind` but with `type: 'poi'` at 40.1: treated as a POI (locked, no name).
5. Stop { id: 2, kind: 'stop', type: 'destination', name: 'Stop A', location: { latitude: 40, longitude: -74 } } with currentLocation null and empty discoveredIds: innerHTML includes 'Stop A', onDiscover not called.

Verify with:
node --test tests/client/location_card_render.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: tap a mystery marker in range → card opens with real name and image; tap a mystery marker out of range → locked card, no reveal and no discovery POST; check a stop card still shows its name.

### Step 13: Location card HTML escaping + tests (3.2)
Depends on: Step 12
Commit: fix(child): escape server data in the location card markup

Prompt (New Chat):
```text
In /workspaces/van-explorer, src/ui/location_card.js interpolates server data (names, description, trivia, prompt_text, choice labels, responses, URLs, alt text) raw into innerHTML. Escape every interpolated value.

Read src/ui/location_card.js whole file (about 200 lines); src/auth/auth_ui.js lines 17-26 (exported escapeHtml).

Change src/ui/location_card.js:
1. Add `import { escapeHtml } from '../auth/auth_ui.js';` at the top.
2. Wrap EVERY interpolated non-numeric value in escapeHtml(...): displayName (in alt attributes, <h1>, and "Look for:"), displayDescription, poi.category (escape after .replace(/_/g, ' ')), trivia, historicalInformation, each funFacts / thingsToLookFor / activities item, familyConnection, each photoUrls url, poi.image_id and choice.image_id, groupTitle, prompt_text, each choice label (including data-choice-name), choice.id and group.id attributes, state.response, and currentLocation coordinates (numbers; keep toFixed output). Do not leave any `${...}` of server/DB text unescaped.
3. Do not change markup structure, class names, ids, event handlers, or the unlock logic.

Append two tests to tests/client/location_card_render.test.js (reuse the fake card/document harness):
- Discovered POI (id in discoveredIds) with name '<img src=x onerror=alert(1)><a href="https://evil.example">x</a>', description '<b>bold</b>', trivia '<script>alert(1)</script>', no image_id: card.innerHTML includes '&lt;img src=x', '&lt;a href=', '&lt;b&gt;bold' and '&lt;script&gt;', and does NOT include '<img src=x', '<a href="https://evil.example"' or '<script>'.
- Unlocked POI (within radius) with a choice group whose choice label is '<img src=z>': innerHTML does not include '<img src=z>' (it appears as &lt;img src=z&gt;).

Verify with:
node --test tests/client/location_card_render.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: as parent, edit a POI name to `<img src=x onerror=alert(1)>` and description to `<b>bold</b>`, then open it in Child View (after discovery) → text shows literally, no broken layout, no outbound link.

### Step 14: Dashboard HTML escaping (3.2)
Depends on: none
Commit: fix(child): escape dashboard values built with innerHTML

Prompt (New Chat):
```text
In /workspaces/van-explorer, src/main.js builds the child dashboard with innerHTML and interpolates town/county/state, stop name and feedback strings unescaped.

Read src/main.js lines 1-10 (imports) and 438-466 (dashboard innerHTML block).

Change src/main.js only:
1. Add `import { escapeHtml } from './auth/auth_ui.js';` to the imports.
2. In the dashboard `dashboardEl.innerHTML = ...` template (~lines 453-463), wrap ${ctx.town}, ${ctx.county}, ${ctx.state}, ${targetStopName}, ${distanceMiles}, ${clockStr} and ${kidStr} with escapeHtml(...).
Keep the exact markup, classes and structure. Do not touch anything else in main.js.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: as parent create a stop named `<img src=x onerror=1>`, start a run, view Child View → the dashboard shows the literal text and no broken image element.

### Step 15: Remove misleading "Reset Trip" button (4.9)
Depends on: Step 11
Commit: fix(child): remove misleading Reset Trip control

Prompt (New Chat):
```text
In /workspaces/van-explorer the child "Reset Trip" button only runs localStorage.clear() (wiping the cached theme) and resets nothing on the server. Remove it.

Read index.html lines 30-42; src/main.js lines 590-605.

Change index.html: delete the line `<button id="reset-discoveries" class="control-button">Reset Trip</button>`. Keep Find Van and Show Journey.
Change src/main.js: delete the whole `const resetBtn = document.getElementById('reset-discoveries'); if (resetBtn) { ... }` block (~lines 595-602).
Do not touch styles or other controls.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: child view shows only "Find Van" and "Show Journey"; no console errors; the cached theme is no longer cleared by any child control.

## C. Auth, proxy, sessions

### Step 16: Allow children to trigger route refresh (2.2)
Depends on: none
Commit: fix(routes): allow any authenticated family member to refresh the active run route

Prompt (New Chat):
```text
In /workspaces/van-explorer, POST /api/runs/:id/route is allowed for any authenticated user (docs/spec-api.md) and the child device calls it, but server/services/route_service.js rejects non-owners with 403.

Read server/services/route_service.js lines 98-133 (computeRoute top and its JSDoc); tests/server/route_service.test.js lines 240-273; tests/server/run_route_refresh.test.js lines 40-60.

Change server/services/route_service.js only: in computeRoute remove the line `if (run.user_id !== Number(callerId)) throw ApiError.forbidden('owner');` (keep the getRunById 404 check). Update the JSDoc: any authenticated family member may request a route for a run; callerId stays in the signature but is not an ownership check.

Update tests/server/route_service.test.js: in the test 'enforces owner authorization and coordinate validation', change the non-owner assertion so computeRoute(runId, legId, 7, '999999', ORIGIN) with a valid stub RESOLVES with a route result (not 403), and rename the test accordingly. Keep the origin 400, unknown run 404 and no-stops 400 assertions.

Verify with:
node --test tests/server/route_service.test.js tests/server/run_route_refresh.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: POST `/api/runs/:id/route` as a child session with `{"lat":40,"lng":-74}` returns 200 (not 403); unauthenticated returns 401.

### Step 17: Proxy auth username adoption + role sync (2.3)
Depends on: none
Commit: fix(auth): adopt existing usernames and sync roles for proxy users

Prompt (New Chat):
```text
In /workspaces/van-explorer, proxy auto-provisioning crashes (500) when a local user already has the proxy username (DUPLICATE_USERNAME), and users.role is set once and never updated from Remote-Groups.

Read server/middleware/auth.js lines 12-55 and 70-115; server/repositories/user_repository.js lines 32-80; tests/server/run_routes.test.js lines 23-40 (dynamic-import test pattern).

Change server/repositories/user_repository.js: add and export:
- `setUserExternalId(db, userId, externalId)`: UPDATE users SET external_id = ? WHERE id = ?;
- `updateUserRole(db, userId, role)`: throw an Error if role is not in VALID_ROLES, else UPDATE users SET role = ? WHERE id = ?.

Change server/middleware/auth.js: import findUserByUsername, findUserById, setUserExternalId, updateUserRole alongside the existing repository imports. In the proxy block inside authenticateRequest, replace the find/create logic with:
1. let user = findUserByExternalId(db, remoteUser);
2. if (!user): const existing = findUserByUsername(db, remoteUser);
   - if existing && existing.external_id === null: setUserExternalId(db, existing.id, remoteUser); user = findUserById(db, existing.id);
   - else if existing: create a shadow user with a unique username: candidate = `${remoteUser}@proxy`; while findUserByUsername(db, candidate) exists, append `-2`, `-3`, ... before the `@` (e.g. `remoteUser-2@proxy`); createUser(db, { username: candidate, displayName: remoteUser, role, passwordHash: null, externalId: remoteUser });
   - else: createUser(db, { username: remoteUser, displayName: remoteUser, role, passwordHash: null, externalId: remoteUser });
3. if (user && user.role !== role) { updateUserRole(db, user.id, role); user = { ...user, role }; }
Keep local session auth, the trusted-IP check, header names and ApiError usage unchanged.

Create tests/server/proxy_auth.test.js: set process.env.AUTH_MODE = 'proxy' and process.env.TRUSTED_PROXY_IPS = '127.0.0.1' BEFORE dynamic `await import(...)` of server/db/connection.js, server/db/migrate.js, server/services/auth_service.js and server/app.js (same pattern as tests/server/run_routes.test.js). Use an in-memory DB and createApp({ db }). Tests (supertest):
- local user 'parent' (created with createUser, password set) sent headers Remote-User: parent and Remote-Groups: parents → GET /api/auth/me returns 200, same user_id, role 'parent';
- next request with Remote-Groups: kids → role 'child' and users.role is 'child' in the DB;
- new Remote-User 'alice' with Remote-Groups: parents is provisioned (row with external_id 'alice', role 'parent');
- local user 'carol' pre-set with external_id 'someoneelse' requested with Remote-User: carol → 200 with a different user id and username starting 'carol' (e.g. 'carol@proxy').

Verify with:
node --test tests/server/proxy_auth.test.js tests/server/auth_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: with default `AUTH_MODE=local`, local login behaves exactly as before.

### Step 18: Proxy auth Authentik header aliases (2.3)
Depends on: Step 17
Commit: feat(auth): accept Authentik proxy header names in proxy auth mode

Prompt (New Chat):
```text
In /workspaces/van-explorer the proxy auth block in server/middleware/auth.js only reads Remote-User / Remote-Groups (Authelia names). Authentik's proxy outpost sends X-authentik-username / X-authentik-groups.

Read server/middleware/auth.js lines 35-115.

Change server/middleware/auth.js only:
1. Add a helper `function getProxyIdentity(req)` that reads username = req.headers['remote-user'] ?? req.headers['x-authentik-username'] and groups = req.headers['remote-groups'] ?? req.headers['x-authentik-groups']; returns { username: (typeof username === 'string' && username.trim() !== '') ? username.trim() : null, groups }.
2. In the proxy block use getProxyIdentity(req): if identity.username is null, fall through as before (req.user = null path unchanged); use identity.username wherever remoteUser was used and identity.groups where req.headers['remote-groups'] was passed to inferRole.
Keep trusted-IP enforcement, inferRole, local session auth and the provisioning logic unchanged.

Extend tests/server/proxy_auth.test.js with a test that sends headers X-authentik-username: alice and X-authentik-groups: parents and asserts GET /api/auth/me returns 200 with role 'parent' (and does not create a second alice user). Do not modify existing tests.

Verify with:
node --test tests/server/proxy_auth.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: none beyond tests (or send curl with the Authentik headers to a server started with `AUTH_MODE=proxy TRUSTED_PROXY_IPS=127.0.0.1`).

### Step 19: `verifyPassword` malformed hash guard (2.4)
Depends on: none
Commit: fix(auth): treat malformed stored password hashes as a failed login

Prompt (New Chat):
```text
In /workspaces/van-explorer, verifyPassword in server/services/auth_service.js can throw a RangeError (500 on login) for a malformed stored hash.

Read server/services/auth_service.js lines 53-76 and 141-157; tests/server/auth_service.test.js lines 37-62.

Change server/services/auth_service.js verifyPassword: after the existing `parts.length !== 3 || parts[0] !== 'scrypt'` check, validate both hex parts: each must be non-empty, even-length and match /^[0-9a-f]+$/i, else return false. Wrap the crypto.scryptSync(...) and crypto.timingSafeEqual(...) calls in try/catch and return false in the catch.

Update tests/server/auth_service.test.js in the hashPassword / verifyPassword describe: add cases asserting verifyPassword returns false without throwing for 'scrypt::', 'scrypt:zz:zz', 'scrypt:abc:def' and 'scrypt:00:aa'; and add a login test: create a user with password 'pw', manually UPDATE users SET password_hash = 'scrypt:zz:zz' WHERE id = ?, then assert login(db, username, 'pw') throws an Error with code 'INVALID_CREDENTIALS' (not RangeError).

Verify with:
node --test tests/server/auth_service.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: none beyond tests.

### Step 20: Session cookie flags + expired-session purge (2.4)
Depends on: none
Commit: fix(auth): set session cookie maxAge/Secure and purge expired sessions on login

Prompt (New Chat):
```text
In /workspaces/van-explorer, the van_session cookie has no maxAge/secure, and expired session rows accumulate in the sessions table.

Read server/routes/auth_routes.js lines 1-52; server/services/auth_service.js lines 24-30 and 141-157; server/repositories/user_repository.js lines 85-132.

Change server/repositories/user_repository.js: add and export `deleteExpiredSessions(db)` that runs `DELETE FROM sessions WHERE expires_at <= ?` with `new Date().toISOString()`.
Change server/services/auth_service.js: import deleteExpiredSessions and call it inside login() just before repoCreateSession (after credentials are verified).
Change server/routes/auth_routes.js: import config from '../config.js' and DEFAULT_SESSION_TTL_SECONDS from '../services/auth_service.js'; in res.cookie('van_session', token, { ... }) add `maxAge: DEFAULT_SESSION_TTL_SECONDS * 1000` and `secure: config.isProduction` (keep httpOnly, sameSite 'Lax', path '/').

Update tests/server/auth_routes.test.js: in the valid-login test also assert the van_session cookie string contains 'Max-Age=' and 'HttpOnly'.
Update tests/server/auth_service.test.js: add a test inserting an already-expired session row directly (INSERT INTO sessions (user_id, token, created_at, expires_at) values with expires_at '2000-01-01T00:00:00.000Z'), then login() and assert the expired row was deleted and the new session exists.

Verify with:
node --test tests/server/auth_routes.test.js tests/server/auth_service.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: log in via browser; DevTools Application → Cookies shows `van_session` with an expiry ~7 days ahead and HttpOnly; when served over HTTPS in production the cookie shows Secure.

### Step 21: Login throttling + client message (2.4)
Depends on: Step 20
Commit: feat(auth): throttle repeated failed logins per username and IP

Prompt (New Chat):
```text
In /workspaces/van-explorer there is no rate limit or lockout on POST /api/auth/login.

Read server/routes/auth_routes.js lines 19-51; server/app.js lines 28-52 (ApiError); src/auth/auth_ui.js lines 27-53 (errorText).

Change server/routes/auth_routes.js: inside createAuthRouter(db) add a per-router `const failedLogins = new Map();` with constants MAX_FAILED_ATTEMPTS = 5 and FAILURE_WINDOW_MS = 15 * 60 * 1000. In the login handler:
- Build key = `${username.trim().toLowerCase()}|${req.ip || ''}` after the input validations.
- Look up the entry; if it exists, is within the window (Date.now() - entry.firstAt < FAILURE_WINDOW_MS) and entry.count >= MAX_FAILED_ATTEMPTS → `return next(new ApiError(429, 'too_many_requests'))`.
- If the window has elapsed, reset the entry.
- On successful login delete the entry.
- In the catch for err.code === 'INVALID_CREDENTIALS': increment the entry count (creating { firstAt: now, count: 1 } if absent or expired) before returning next(ApiError.unauthorized()). Other errors pass through unchanged.

Change src/auth/auth_ui.js errorText: add `case 429: return 'Too many attempts. Please wait a few minutes and try again.';` before the default.

Update tests/server/auth_routes.test.js: add a describe that uses a unique username 'throttleuser' (no such user) and sends 5 wrong-password logins (each 401 with error 'unauthorized'), then a 6th attempt returns 429 with body.error 'too_many_requests'; also assert a wrong-password login for 'parent1' still returns 401 (separate key). Do not change the existing tests.

Verify with:
node --test tests/server/auth_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: submit a wrong password 5 times on the login screen → 6th shows "Too many attempts. Please wait a few minutes and try again."; a different username still responds normally.

### Step 22: Remove unused `SESSION_SECRET` signing (2.4, 5.1)
Depends on: Step 20
Commit: refactor(config): remove unused SESSION_SECRET cookie signing

Prompt (New Chat):
```text
In /workspaces/van-explorer, SESSION_SECRET signs nothing: sessions are opaque DB tokens read from req.cookies.van_session, never signedCookies.

Read server/config.js lines 34-64; server/app.js lines 100-112 (cookieParser line).

Change server/config.js: remove the sessionSecret property and its 4-line comment block (crypto import may remain only if still used elsewhere — remove the `import crypto from 'node:crypto';` line if it becomes unused).
Change server/app.js: change `app.use(cookieParser(config.sessionSecret));` to `app.use(cookieParser());`.
Do NOT touch docs, .env.example or any other file (docs are updated in a separate step).

Verify with:
node --test tests/server/auth_routes.test.js tests/server/auth_service.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: log out and log back in locally with an existing `.env` that still contains `SESSION_SECRET` — it is simply ignored; sessions still work and survive a server restart.

## D. Images & migrations

### Step 23: Enforce exactly one image target (2.5, 5.3)
Depends on: none
Commit: fix(images): require exactly one image target

Prompt (New Chat):
```text
In /workspaces/van-explorer, POST /api/images must require exactly one of stop_id / poi_id / choice_id (docs/spec-api.md), but assertImageTargetOwner silently accepts zero targets.

Read server/repositories/image_repository.js lines 23-34; server/services/image_service.js lines 61-66 and 109-120; tests/server/image_routes.test.js whole file (283 lines).

Change server/repositories/image_repository.js assertImageTargetOwner:
- if provided.length > 1 → throw ApiError.badRequest('target', 'exactly one of stop_id, poi_id, choice_id may be set');
- if provided.length === 0 → throw ApiError.badRequest('target', 'exactly one of stop_id, poi_id, choice_id must be set');
(Do not change the ownership checks.)

Update tests/server/image_routes.test.js:
- In `before`, seed a trip/leg/stop and a POI owned by imgparent (use direct SQL inserts or the trip_repository helpers) and store their ids in module variables stopId and poiId.
- Every POST /api/images request that currently has no target must send `.field('stop_id', String(stopId))` (or poi_id): the upload in 'returns 201 and creates a stored image row', the child-blocked upload, the child-read setup upload, the invalid-MIME upload (leave this one WITHOUT a target if you prefer — it must still 400 field 'mimeType' because mime is checked before targets — but safest is to add stop_id there too), the multiple-FK test (keep both fields), the ext_url tests and the DELETE tests' uploads (add target fields; for ext_url `.field('ext_url', ...)` add `.field('poi_id', String(poiId))`).
- Add a test 'returns 400 when no target is provided': parent uploads pngBuffer with only `.attach('image', ...)` → 400, body.error 'invalid', body.field 'target'.
- Add a test 'accepts a JSON ext_url body with a target': POST /api/images `.send({ ext_url: 'https://example.com/json.jpg', poi_id: poiId })` → 201 and content_type 'image/external'.

Verify with:
node --test tests/server/image_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: in the trip editor POI/stop image pickers uploads still work (they always send a target); `curl` POST /api/images with only `ext_url` returns 400 field `target`.

### Step 24: Upload decode failures → 400 (2.5)
Depends on: Step 23
Commit: fix(images): return 400 when an uploaded image cannot be decoded

Prompt (New Chat):
```text
In /workspaces/van-explorer, a file with an allowed MIME but invalid bytes makes sharp throw and the route returns 500. It must return 400 on field 'image'.

Read server/services/image_service.js lines 1-33 (UPLOAD_MIME_TYPES, sharp import) and 52-95 (saveUploadedImage); tests/server/image_routes.test.js lines 161-178 (invalid MIME test).

Change server/services/image_service.js saveUploadedImage:
- Wrap the `await Promise.all([ sharp(...).toFile(web), sharp(...).toFile(thumb) ])` block in try/catch. In the catch: best-effort delete any partially written files with `await fs.rm(path.join(uploadDir, webName), { force: true })` and the same for thumbName (wrap each in try/catch), then `throw ApiError.badRequest('image', 'image could not be decoded')`.
- Keep the MIME allow-list check and assertImageTargetOwner order unchanged. Do not remove HEIC from the allow-list.

Update tests/server/image_routes.test.js: add a test that uploads `Buffer.from('definitely not an image')` with filename 'bad.png' and contentType 'image/png' (include `.field('stop_id', String(stopId))` like the other parent uploads) and asserts 400, body.error 'invalid', body.field 'image'. Also assert no images row was created for that upload.

Verify with:
node --test tests/server/image_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: upload a `.png` file that is actually text via the image picker → inline error appears (not a generic failure); the app stays usable.

### Step 25: External image URLs https-only (2.5)
Depends on: Step 23
Commit: fix(images): only accept https URLs for external images

Prompt (New Chat):
```text
In /workspaces/van-explorer, saveExternalImage accepts both http: and https: URLs; the CSP img-src does not allow http:, so http URLs only fail later in the browser.

Read server/services/image_service.js lines 97-132; tests/server/image_routes.test.js lines 198-235.

Change server/services/image_service.js saveExternalImage: change the protocol check to `if (!parsed || parsed.protocol !== 'https:')` and the message to 'must be an https URL'. Keep the rest unchanged.

Update tests/server/image_routes.test.js: in the ext_url describe add a test that POST /api/images with `.send({ ext_url: 'http://example.com/photo.jpg', poi_id: poiId })` returns 400 with field 'ext_url'; keep the existing https tests (they must include a target field per Step 23).

Verify with:
node --test tests/server/image_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: in the parent image picker, entering an `http://` image URL shows the inline "Please check the \"ext_url\" field." error; an `https://` URL still works.

### Step 26: Diagnosis — zero-target image rows in live DB (2.5, 5.3)
Depends on: none
Commit: none

Prompt (New Chat):
```text
This is a diagnosis-only task in /workspaces/van-explorer. Do not modify the database or any file.

Run this read-only command against the default database (adjust DB_PATH by prefixing the env var if your database is elsewhere):

node --input-type=module -e "import Database from 'better-sqlite3'; const db = new Database(process.env.DB_PATH || './data/app.db', { readonly: true }); const rows = db.prepare('SELECT id, owner, file, web, thumb, ext_url, created_at FROM images WHERE stop_id IS NULL AND poi_id IS NULL AND choice_id IS NULL').all(); console.log(JSON.stringify(rows, null, 2)); console.log('count=' + rows.length); db.close();"

Report the count and ids of images with no target (they will be deleted by the upcoming migration), and list any orphaned upload files in data/uploads if easy to compare (optional). Do not change any file.

Verify with:
git status --short
then finish and summarize. Do not commit.
```
Manual check: review the printed list and confirm you accept deleting those rows (files on disk are left in `data/uploads`; remove them manually if desired).

### Step 27: Migrations run with FK enforcement off (2.5, 5.10)
Depends on: none
Commit: fix(db): apply migrations with foreign-key enforcement temporarily disabled

Prompt (New Chat):
```text
In /workspaces/van-explorer, server/db/migrate.js runs each migration inside a transaction with PRAGMA foreign_keys=ON, which prevents the table rebuilds needed to change CHECK constraints safely. Disable FK enforcement for the duration of migrate() and restore it afterwards.

Read server/db/migrate.js whole file (70 lines) and tests/server/db.test.js lines 46-58.

Change server/db/migrate.js migrate(db):
- Capture `const fkWasOn = db.pragma('foreign_keys', { simple: true });` before the loop, call `db.pragma('foreign_keys = OFF');`, and wrap the pending-migration loop in try/finally that restores `db.pragma('foreign_keys = ' + (fkWasOn ? 'ON' : 'OFF'))`.
- Add a short comment explaining this is the standard SQLite procedure for table rebuilds and that migrate() is not called concurrently.
- Keep the transaction-per-migration, the _migrations bookkeeping and the returned pending list unchanged.

Add a test in tests/server/db.test.js (in the foreign keys describe, or a new describe): after calling migrate(db) on a fresh :memory: DB, `db.pragma('foreign_keys', { simple: true })` is still 1. Use a fresh DB opened/migrated/closed inside the test so you don't disturb the shared db.

Verify with:
node --test tests/server/db.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: none beyond tests.

### Step 28: Migration 0004 — images CHECK = 1 + cascading targets (2.5, 5.3)
Depends on: Steps 23, 26, 27
Commit: feat(db): require exactly one image target and cascade image rows on target delete

Prompt (New Chat):
```text
In /workspaces/van-explorer, the images table allows zero targets and uses ON DELETE SET NULL on its target FKs, which conflicts with an exactly-one CHECK. Add migration 0004 to rebuild the images table.

Read server/db/migrations/0001_init.sql lines 92-127; server/db/migrations/0003_settings.sql (style); tests/server/db.test.js lines 60-98.

Create server/db/migrations/0004_images_exact_target.sql with exactly this SQL:
DELETE FROM images WHERE stop_id IS NULL AND poi_id IS NULL AND choice_id IS NULL;

CREATE TABLE images_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner INTEGER NOT NULL REFERENCES users(id),
  stop_id INTEGER NULL REFERENCES stops(id) ON DELETE CASCADE,
  poi_id INTEGER NULL REFERENCES pois(id) ON DELETE CASCADE,
  choice_id INTEGER NULL REFERENCES choices(id) ON DELETE CASCADE,
  file TEXT NOT NULL,
  web TEXT NULL,
  thumb TEXT NULL,
  ext_url TEXT NULL,
  content_type TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (
    (CASE WHEN stop_id IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN poi_id IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN choice_id IS NOT NULL THEN 1 ELSE 0 END) = 1
  )
);
INSERT INTO images_new (id, owner, stop_id, poi_id, choice_id, file, web, thumb, ext_url, content_type, width, height, created_at)
  SELECT id, owner, stop_id, poi_id, choice_id, file, web, thumb, ext_url, content_type, width, height, created_at FROM images;
DROP TABLE images;
ALTER TABLE images_new RENAME TO images;
CREATE INDEX idx_images_owner ON images(owner);
CREATE INDEX idx_images_stop_id ON images(stop_id);
CREATE INDEX idx_images_poi_id ON images(poi_id);
CREATE INDEX idx_images_choice_id ON images(choice_id);
Do not modify any other migration.

Update tests/server/db.test.js images CHECK describe (keep the existing >1 test): after migrate(), add a test that inserting an image row with stop_id, poi_id and choice_id all NULL throws /CHECK constraint failed/; add a test that deleting the target stop deletes the image row (insert a trip/leg/stop, insert an image with stop_id, DELETE FROM stops WHERE id = ?, then assert the images row is gone).

Verify with:
node --test tests/server/db.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: before running the app, back up the DB (`./server/scripts/backup_db.sh`); start the server (`npm run dev:server`) and confirm migrations apply and the app still lists trips/images; check the Step 26 zero-target rows are gone.

### Step 29: Trip deletion removes image files (2.5)
Depends on: Step 28
Commit: fix(trips): delete uploaded image files when a trip is deleted

Prompt (New Chat):
```text
In /workspaces/van-explorer, deleting a trip cascades image rows (after migration 0004) but leaves the WebP files in UPLOAD_DIR. Add best-effort file cleanup to DELETE /api/trips/:id.

Read server/services/image_service.js lines 39-47, 160-217 (createImageService/deleteImage pattern); server/routes/trip_routes.js lines 60-64 (options) and 134-148 (DELETE /api/trips/:id); server/app.js lines 129-140 (where createTripRouter is mounted).

Change server/services/image_service.js: in addition to createImageService, add and export two standalone helpers:
- `collectTripImageFiles(db, tripId)`: SELECT i.web, i.thumb FROM images i LEFT JOIN stops s ON i.stop_id = s.id LEFT JOIN legs l ON s.leg_id = l.id LEFT JOIN pois p ON i.poi_id = p.id LEFT JOIN choices c ON i.choice_id = c.id LEFT JOIN choice_groups g ON c.group_id = g.id LEFT JOIN stops cs ON g.stop_id = cs.id LEFT JOIN legs cl ON cs.leg_id = cl.id WHERE l.trip_id = ? OR p.trip_id = ? OR cl.trip_id = ? — return an array of { web, thumb } rows.
- `async function removeImageFiles(uploadDir, rows)`: for each row and each of web/thumb that is truthy, `await fs.unlink(path.join(uploadDir, path.basename(name)))`, ignoring ENOENT.

Change server/routes/trip_routes.js: accept `uploadDir` in the options object (createTripRouter(db, { geocodeService, uploadDir } = {})); import config from '../config.js' and the two helpers. In DELETE /api/trips/:id: before deleteTrip, capture `const files = collectTripImageFiles(db, id);`; after deleteTrip succeeds, `await removeImageFiles(uploadDir ?? config.uploadDir, files);` (route handler becomes async), then respond `{ success: true }`. Wrap the unlink in try/catch so a filesystem error does not fail the delete.
Change server/app.js: pass uploadDir to createTripRouter: `app.use(createTripRouter(db, { uploadDir }));`.

Create tests/server/trip_image_cleanup.test.js (node:test + supertest, in-memory DB, temp uploadDir like tests/server/image_routes.test.js): create parent user + trip/leg/stop via repositories, upload a PNG to the stop via POST /api/images (multipart with stop_id), assert web and thumb files exist, DELETE /api/trips/:id as the parent → 200, images row gone (DB) and both files no longer exist on disk.

Verify with:
node --test tests/server/trip_image_cleanup.test.js tests/server/trip_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: upload an image to a stop, note its files in `data/uploads`, delete the trip in the parent UI → 200, image row gone, files removed from `data/uploads`.

### Step 30: Migration 0005 — drop `revealed` status (5.10)
Depends on: Step 27
Commit: feat(db): remove unused revealed status from run_pois

Prompt (New Chat):
```text
In /workspaces/van-explorer, run_pois.status allows 'revealed' (0002_runs.sql:64) but the server only ever writes 'hidden' or 'discovered'. Add migration 0005 to rebuild run_pois with status IN ('hidden','discovered').

Read server/db/migrations/0002_runs.sql lines 50-65 and 130-133 (run_pois table + its indexes); server/repositories/run_repository.js line 41; server/repositories/run_state_repository.js line 204.

Create server/db/migrations/0005_run_pois_status.sql with exactly this SQL:
CREATE TABLE run_pois_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  run_id INTEGER NOT NULL REFERENCES trip_runs(id) ON DELETE CASCADE,
  def_id INTEGER NULL REFERENCES pois(id) ON DELETE SET NULL,
  leg_id INTEGER NULL REFERENCES run_legs(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  trivia TEXT NULL,
  unlock_radius_m INTEGER NOT NULL,
  image_id INTEGER NULL REFERENCES images(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('hidden', 'discovered'))
);
INSERT INTO run_pois_new (id, description, category, run_id, def_id, leg_id, name, lat, lng, trivia, unlock_radius_m, image_id, sort_order, status)
  SELECT id, description, category, run_id, def_id, leg_id, name, lat, lng, trivia, unlock_radius_m, image_id, sort_order,
         CASE WHEN status = 'revealed' THEN 'hidden' ELSE status END
  FROM run_pois;
DROP TABLE run_pois;
ALTER TABLE run_pois_new RENAME TO run_pois;
CREATE INDEX idx_run_pois_run_id ON run_pois(run_id);
CREATE INDEX idx_run_pois_def_id ON run_pois(def_id);
CREATE INDEX idx_run_pois_leg_id ON run_pois(leg_id);
CREATE INDEX idx_run_pois_image_id ON run_pois(image_id);
Do not modify any other migration or server code.

Update tests/server/db.test.js: add tests that (after migrate) inserting a run_pois row with status 'revealed' throws /CHECK constraint failed/ and status 'hidden' succeeds (create the needed user/trip/run rows first with direct inserts).

Verify with:
node --test tests/server/db.test.js tests/server/run_repository.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: start the server with the existing DB, confirm migration applies and old runs still load (active run POIs show as before).

## E. CSP, live run, routing, run validation

### Step 31: CSP hardening directives + test (2.6)
Depends on: none
Commit: fix(server): add stricter CSP directives

Prompt (New Chat):
```text
In /workspaces/van-explorer, server/app.js sets helmet CSP with useDefaults:false and omits object-src, base-uri, frame-ancestors and form-action.

Read server/app.js lines 70-98 (helmet contentSecurityPolicy) and tests/server/static.test.js lines 28-57.

Change server/app.js only: in the directives object add:
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'frame-ancestors': ["'none'"],
  'form-action': ["'self'"],
Keep all existing directives (default-src, script-src, style-src, img-src, connect-src) unchanged.

Update tests/server/static.test.js: add a test that GET '/' returns a content-security-policy header containing `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'` and `form-action 'self'`.

Verify with:
node --test tests/server/static.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: load the child and parent views in the browser; no CSP violations in the console for normal use (Leaflet CDN scripts and OSM tiles still load).

### Step 32: Live-run progress ×100 (4.2)
Depends on: none
Commit: fix(parent): show live-run progress as a percentage

Prompt (New Chat):
```text
In /workspaces/van-explorer, live_run_panel.js rounds trip_runs.progress (0..1) without scaling, so the panel always shows 0-1%.

Read src/parent/live_run_panel.js lines 31-36 and 53-57.

Change src/parent/live_run_panel.js only: change line ~32 to
  const progress = Number.isFinite(run.progress) ? Math.round(run.progress * 100) : 0;
Keep the rest of panelHtml unchanged.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: parent live run panel shows 0% at start and a realistic percentage after the child device moves along the route.

### Step 33: Live-run stop duplicate listeners (4.3)
Depends on: Step 32
Commit: fix(parent): stop duplicating click listeners in the live run panel

Prompt (New Chat):
```text
In /workspaces/van-explorer, renderLiveRunPanel re-renders into the same container and calls container.addEventListener('click', ...) each time, so after N renders one click fires N PATCH requests.

Read src/parent/live_run_panel.js lines 89-215 (especially the container.addEventListener('click', async (event) => { ... }) block around lines 169-186).

Change src/parent/live_run_panel.js only: replace `container.addEventListener('click', async (event) => { ... });` with a property handler `container.onclick = async (event) => { ... };` (assigning the property replaces any previous handler, so it cannot accumulate). Keep the handler body identical. Leave the `.lvr-choices` submit listener and the `.lvr-add__form` submit listener as they are (they attach to freshly created child elements each render).

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: open the live run panel, click Pause/Resume and Skip a few times (each click re-renders); DevTools Network shows exactly one PATCH per click (previously it grew).

### Step 34: Live-run stop list keeps leg order (4.9)
Depends on: Step 33
Commit: fix(parent): keep leg order in the live-run stop list

Prompt (New Chat):
```text
In /workspaces/van-explorer, panelHtml in live_run_panel.js flattens all legs' stops and sorts them globally by sort_order, losing leg order.

Read src/parent/live_run_panel.js lines 31-46.

Change src/parent/live_run_panel.js only: replace the stops construction (lines ~33-35) with:
  const stops = legs.flatMap((leg) => (leg.run_stops || []).slice().sort((a, b) => (a.sort_order - b.sort_order) || (a.id - b.id)));
Keep the rest of panelHtml unchanged.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: with a run containing 2 legs with several stops each, the live run panel lists all leg-1 stops first (in sort_order), then all leg-2 stops.

### Step 35: Live-run add-stop leg selector (4.9)
Depends on: Step 34
Commit: feat(parent): let parents choose the leg for an unplanned stop

Prompt (New Chat):
```text
In /workspaces/van-explorer, the live run panel's "Add Unplanned Stop" form always attaches the new stop to run.cur_leg_id (or the first leg) and has no leg selector.

Read src/parent/live_run_panel.js lines 31-86 (panelHtml, the `.lvr-add__form` markup) and 188-214 (form submit handler).

Change src/parent/live_run_panel.js:
1. In the `.lvr-add__form` markup add a leg select as the first field:
   <label>Leg <select name="leg_id">${legs.map((l) => `<option value="${l.id}"${l.id === run.cur_leg_id ? ' selected' : ''}>${escapeHtml(l.name || 'Leg')}</option>`).join('')}</select></label>
2. In the submit handler replace the legId calculation (currently `const legId = Number.isInteger(run.cur_leg_id) ? run.cur_leg_id : (legs[0] ? legs[0].id : undefined);`) with:
   const legId = Number(form.elements.leg_id.value);
   if (!Number.isInteger(legId) || legId <= 0) return bad('Please choose a leg for the new stop.');
   (remove the old "This run has no leg" check or keep it only if legs is empty, before reading the select).
Keep the rest of the form and the PATCH payload unchanged.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: run with 2 legs; add an unplanned stop choosing leg 2 → the new stop appears under leg 2 on the child map after the next poll and in the live panel list.

### Step 36: Route service uses remaining stops + tests (4.4)
Depends on: Step 16
Commit: fix(routes): route through the remaining planned stops passed by the run endpoint

Prompt (New Chat):
```text
In /workspaces/van-explorer, run_routes.js passes the remaining planned/active stops (across legs) as a 6th argument to computeRoute, but route_service.js ignores it and re-queries one leg with no status filter.

Read server/services/route_service.js lines 98-150 (computeRoute and its stops query); server/routes/run_routes.js lines 195-216; tests/server/route_service.test.js lines 31-156 and 267-273.

Change server/services/route_service.js:
1. Change the signature to `async function computeRoute(runId, legId, segmentId, callerId, origin, remainingStops)` and update the JSDoc to document remainingStops as optional [{ lat, lng }] in journey order (planned/active stops across all legs).
2. Build `stops` as: if Array.isArray(remainingStops) && remainingStops.length > 0, use `remainingStops.map((s) => [s.lat, s.lng])`; otherwise fall back to the existing DB query but add `AND s.status IN ('planned', 'active')` to the WHERE clause. Keep the existing `if (stops.length === 0) throw ApiError.badRequest('stops', 'leg has no stops to route to');` check.
Leave the cache key, Google request body building, error mapping and caching unchanged.

Update tests/server/route_service.test.js: keep existing tests (5-arg calls still use the DB fallback). Add:
- a test that a 6th argument with stops [{lat: STOP_A.lat, lng: STOP_A.lng}, {lat: STOP_B.lat, lng: STOP_B.lng}] is used: assert the request body destination is STOP_B and intermediates is STOP_A; seed the run with a single leg containing only STOP_A so the fallback could not produce STOP_B.
- a test that the DB fallback excludes skipped stops: seed a run with STOP_A planned and STOP_B marked skipped (UPDATE run_stops SET status = 'skipped' WHERE ...), call with 5 args, assert destination is STOP_A and intermediates is [].

Verify with:
node --test tests/server/route_service.test.js tests/server/run_route_refresh.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: with a 2-leg run and a skipped stop, trigger a route refresh (parent force or wait for cooldown) → DevTools/route_cache shows the destination is the last planned stop across legs and skipped stops are not included.

### Step 37: Route endpoint coordinate ranges (4.4)
Depends on: none
Commit: fix(routes): reject out-of-range lat/lng on route requests

Prompt (New Chat):
```text
In /workspaces/van-explorer, POST /api/runs/:id/route only checks that lat/lng are finite, not that lat is within ±90 and lng within ±180.

Read server/routes/run_routes.js lines 157-176 (the coordinate validation and force check); tests/server/run_route_refresh.test.js lines 95-133 (test style and postRoute helper).

Change server/routes/run_routes.js only: after the existing `if (!Number.isFinite(lat) || !Number.isFinite(lng))` check, add:
  if (lat < -90 || lat > 90) return next(ApiError.badRequest('lat', 'lat must be between -90 and 90'));
  if (lng < -180 || lng > 180) return next(ApiError.badRequest('lng', 'lng must be between -180 and 180'));
Keep everything else unchanged.

Update tests/server/run_route_refresh.test.js: add a test after the existing ones (computeAttempts before it must stay unchanged afterwards):
- postRoute(parentToken, { lat: 999, lng: -74 }) → 400 with body.field 'lat';
- postRoute(parentToken, { lat: 40, lng: 181 }) → 400 with body.field 'lng';
assert computeAttempts did not increase.

Verify with:
node --test tests/server/run_route_refresh.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: none beyond tests.

### Step 38: `updateRunLifecycle` validation + tests (4.5)
Depends on: none
Commit: fix(runs): validate run-stop edits in updateRunLifecycle

Prompt (New Chat):
```text
In /workspaces/van-explorer, updateRunLifecycle (run_state_repository.js) does no field or leg ownership validation: a bogus leg_id causes a SQLite FK error (500) and lat:'abc' is stored.

Read server/repositories/run_state_repository.js lines 1-93; server/services/trip_validation.js lines 134-148 (validateStopInput); tests/server/run_state_repository.test.js lines 50-83.

Change server/repositories/run_state_repository.js:
1. Import validateStopInput from '../services/trip_validation.js'.
2. In the edit loop, for action 'add' (after the existing required-fields check): verify the leg belongs to the run: `const runLeg = db.prepare('SELECT id FROM run_legs WHERE id = ? AND run_id = ?').get(edit.leg_id, runId); if (!runLeg) throw ApiError.badRequest('leg_id', 'leg_id does not belong to this run');`. Then validate the stop fields by building an input object with name, lat, lng plus optional city/county/state/stop_type/description/sort_order only when present on edit, pass it to validateStopInput(input) (non-partial; it throws ApiError 400 with field name/lat/lng on bad input) and use the validated values in the INSERT (v.name, v.lat, v.lng, v.city ?? null, v.county ?? null, v.state ?? null, v.stop_type ?? null, v.description, v.sort_order ?? 0).
3. For action 'update': build a partial object from the keys of STOP_EDITABLE_FIELDS that exist on edit, validate it with validateStopInput(partialObject, { partial: true }), and build the SET list from the validated result (v[f] !== undefined). If there are no fields, continue as before.
Keep action 'skip', the run existence/owner check, transaction wrapper and return value unchanged.

Update tests/server/run_state_repository.test.js: add tests (in the updateRunLifecycle describe):
- 'add' with a leg_id from another run (insert a second run + its run_legs row, or use a nonexistent leg id 999999) rejects with ApiError status 400 and field 'leg_id', and inserts no run_stops row;
- 'add' with lat: 'abc' rejects with ApiError status 400 and field 'lat', and inserts no row;
- 'update' with lat: 999 rejects with ApiError status 400 and field 'lat' without changing the row.
Import ApiError from '../../server/app.js' in the test file to assert instanceof.

Verify with:
node --test tests/server/run_state_repository.test.js tests/server/run_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: none beyond tests (PATCH /api/runs/:id with a bogus leg_id or bad lat now returns 400, not 500).

### Step 39: `updateRunState` cur_leg/cur_stop validation + tests (4.5)
Depends on: Step 38
Commit: fix(runs): validate cur_leg and cur_stop references in updateRunState

Prompt (New Chat):
```text
In /workspaces/van-explorer, updateRunState sets cur_leg_id / cur_stop_id from payload keys cur_leg / cur_stop without checking they belong to the run, so a bogus id hits an FK error (500).

Read server/repositories/run_state_repository.js lines 95-161; tests/server/run_state_repository.test.js lines 85-107.

Change server/repositories/run_state_repository.js updateRunState:
- Before building the SET list, validate present keys: if the payload has own property 'cur_leg' and p.cur_leg !== null: require Number.isInteger(p.cur_leg) and a row in `SELECT id FROM run_legs WHERE id = ? AND run_id = ?`; otherwise throw ApiError.badRequest('cur_leg', 'cur_leg must be a leg of this run'). Same for 'cur_stop' against run_stops with field 'cur_stop' and message 'cur_stop must be a stop of this run'. null is allowed (clears the column).
- Keep all other validations (last_lat/last_lng finite, progress range, last_gps_at string), the stale-GPS guard, the UPDATE and the returned shape unchanged.

Update tests/server/run_state_repository.test.js (updateRunState describe): add a test that cur_leg: 999999 rejects with ApiError 400 field 'cur_leg' and cur_stop: 999999 rejects with ApiError 400 field 'cur_stop' (no 500), and that cur_leg: null is accepted.

Verify with:
node --test tests/server/run_state_repository.test.js tests/server/run_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: none beyond tests (PATCH /api/runs/:id/state with a bad cur_leg/cur_stop returns 400).

### Step 40: Only one active run at a time (4.7)
Depends on: none
Commit: fix(runs): end all active runs when starting a new run

Prompt (New Chat):
```text
In /workspaces/van-explorer there must never be more than one active/paused run at a time (single family). createRunFromTrip only ends prior runs for the same trip.

Read server/repositories/run_repository.js lines 14-32; tests/server/run_repository.test.js lines 47-94.

Change server/repositories/run_repository.js only: in createRunFromTrip change the end-prior-runs UPDATE to
  db.prepare("UPDATE trip_runs SET status = 'ended', ended_at = ? WHERE status IN ('active', 'paused')").run(ts);
(remove the `AND trip_id = ?` filter and the tripId argument). Update the function doc comment (lines 14-18) to say any existing active/paused run (any trip) is ended first.

Update tests/server/run_repository.test.js: keep the existing same-trip test; add a test creating two trips and starting a run on each — after the second start the first run (other trip) has status 'ended' with ended_at set, and getActiveRunHydrated(db) returns the second run.

Verify with:
node --test tests/server/run_repository.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: start a run on trip A, then start a run on trip B in the parent UI → trip A's run is ended (live panel/open run reflects only trip B).

## F. GPS, offline, logout, misc

### Step 41: Dead reckoning estimates, 300 s cap, no fake GPS sync (4.6)
Depends on: Steps 8, 11
Commit: fix(child): bound dead reckoning and stop syncing estimates as GPS fixes

Prompt (New Chat):
```text
In /workspaces/van-explorer, src/main.js dead reckoning has no time cap, synthesizes a location with timestamp: now, and handleLocationUpdate PATCHes it to the server as last_lat/last_lng/last_gps_at as if it were real GPS. Fix per decision: keep last position, estimate only with a recent speed, max 300 s, never unlock discoveries or write GPS state from estimates.

Read src/main.js lines 131-143 (local state declarations in runChildApp), 316-503 (handleLocationUpdate), 505-579 (startDeadReckoning and tracking setup).

Change src/main.js only:
1. Near the other `let` declarations at the top of runChildApp add `const DEAD_RECKONING_MAX_MS = 300000;` and `const RECENT_SPEED_MAX_AGE_MS = 120000;` (or module-level constants).
2. Change `function startDeadReckoning()` to return a boolean:
   - return false if deadReckoningTimerId !== null, or estimatedSpeedMps === null, or currentRouteIndex === null, or cumulativeDistances.length === 0, or lastGpsTimestamp === null, or `Date.now() - lastGpsTimestamp > RECENT_SPEED_MAX_AGE_MS` (no recent speed).
   - inside the interval callback, before computing elapsed: `if (Date.now() - lastGpsTimestamp >= DEAD_RECKONING_MAX_MS) { clearInterval(deadReckoningTimerId); deadReckoningTimerId = null; if (typeof setGpsWaiting === 'function') setGpsWaiting(true); return; }`
   - add `estimated: true` to syntheticLoc.
   - return true after starting the interval.
3. In handleLocationUpdate: at the top of the try block set `const isEstimate = loc.estimated === true;`. When isEstimate is true: skip the runSync runtime-state sync block and skip the runSync.checkDeviationAndReroute call (leave progress/van marker/dashboard/updateVanMarker/setCurrentVanCoords/refreshPoiMarkers running so the map still moves). When isEstimate is false: also call `if (typeof setGpsWaiting === 'function') setGpsWaiting(false);` (function is added in the next step; guard with typeof for now).
Do not change the stale-GPS handling, speed estimate math, UI markup or API calls elsewhere.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: simulate GPS loss (DevTools → Sensors → Location: Off after a fix at speed, or block geolocation): the van marker keeps moving along the route for at most 5 minutes then stops; Network shows no `/api/runs/:id/state` PATCH carrying the estimated position (trip_runs.last_gps_at unchanged); a discovery does not unlock from the estimated position; when a real fix returns the marker snaps to it and syncing resumes.

### Step 42: "Waiting for GPS" status and manual-only Demo Mode (4.6)
Depends on: Step 41
Commit: fix(child): show Waiting for GPS on GPS loss and make Demo Mode manual only

Prompt (New Chat):
```text
In /workspaces/van-explorer, on a transient GPS error (code 2/3) with no speed estimate, src/main.js automatically switches to simulated tracking (initMockTracking). Per decision it must instead show "Waiting for GPS" and offer Demo Mode only as a manual button. The next-step hooks in startDeadReckoning/handleLocationUpdate use `typeof setGpsWaiting === 'function'`.

Read src/main.js lines 505-579 (startDeadReckoning, tracking setup and error callback), 620-627 (demo button handler); index.html lines 28-54; styles/main.css lines 1-20 (for style conventions).

Change index.html: immediately after the `<div id="offline-banner" ...>` line inside #child-app, add:
        <div id="gps-status" class="gps-status" hidden>
            <span>Waiting for GPS…</span>
            <button id="gps-demo-status" class="control-button" type="button">Use Demo Mode</button>
        </div>

Change styles/main.css: append a `.gps-status` rule at the end of the file:
.gps-status { padding: 8px 12px; text-align: center; font-weight: 700; background: #fff3cd; color: #664d03; }
.gps-status[hidden] { display: none; }

Change src/main.js:
1. Add a module-level (top-level) function declaration `function setGpsWaiting(visible) { const el = document.getElementById('gps-status'); if (el) el.hidden = !visible; }` so the hoisted function is visible to startDeadReckoning and handleLocationUpdate.
2. In the startRealTracking error callback: for error.code === 2 || error.code === 3, replace the current "start DR else initMockTracking" logic with `if (!startDeadReckoning()) { setGpsWaiting(true); }`. Keep the code===1 overlay behavior unchanged. Do not call initMockTracking from the error callback any more.
3. In the existing `#gps-demo` button handler: before initMockTracking(), stop any dead reckoning timer if `deadReckoningTimerId !== null` (clearInterval + set null) and call setGpsWaiting(false).
4. In the try block near the demoBtn handler add a listener for `#gps-demo-status`: on click, setGpsWaiting(false), stop any dead reckoning timer (same clearInterval + null), and call initMockTracking().
5. In initMockTracking, pass an explicit start point as startTracking's 4th argument so manual Demo Mode also works when no GPS fix has ever arrived (startTracking otherwise refuses to start without a known position): `const startPoint = lastCoords ? { lat: lastCoords.latitude, lng: lastCoords.longitude } : (Array.isArray(routePoints) && routePoints[0] ? { lat: routePoints[0].lat, lng: routePoints[0].lng } : null);` then `stopTracking = startTracking(routePoints, handleLocationUpdate, { speedMultiplier: 20 }, startPoint);`. Do not change startTracking's no-known-position guard in location_service.js.
Do not change anything else.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: block location permission/position, after a moving fix deny GPS → banner shows "Waiting for GPS…"; tracking does not switch to simulated movement automatically; pressing "Use Demo Mode" starts simulated tracking and hides the banner; "Try Again" still reloads. Cold-start check: reload the child view with no position ever delivered (DevTools Sensors → Location unavailable) → banner shows "Waiting for GPS…"; press "Use Demo Mode" → the van marker starts at the route origin and advances along the route (Demo Mode was a silent no-op before item 5 above).

### Step 43: `run_sync` mutation-id fallback + test (4.9, 5.8)
Depends on: none
Commit: fix(client): generate mutation ids without crypto.randomUUID on insecure origins

Prompt (New Chat):
```text
In /workspaces/van-explorer, src/services/run_sync.js calls crypto.randomUUID() which is undefined on plain-HTTP LAN origins (non-secure context).

Read src/services/run_sync.js lines 1-100.

Change src/services/run_sync.js:
1. Add and export `function newMutationId(cryptoObj = globalThis.crypto)`:
   if (cryptoObj && typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID();
   return 'mut-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
2. Replace both `const clientMutationId = crypto.randomUUID();` lines (sendDiscovery ~line 72 and sendChoiceSelection ~line 85) with `const clientMutationId = newMutationId();`.
Keep the rest of the file unchanged.

Create tests/client/run_sync.test.js (node:test + node:assert/strict) importing { createRunSync, newMutationId } from '../../src/services/run_sync.js':
- newMutationId() with no arguments returns a non-empty string;
- newMutationId({}) and newMutationId({ randomUUID: undefined }) return a string starting 'mut-';
- newMutationId({ randomUUID: () => 'fixed-uuid' }) returns 'fixed-uuid';
- createRunSync(1, { syncService: { executeOrQueue: async (item) => { seen.push(item); return item; } } }) — call sendDiscovery(5) and sendChoiceSelection(2, 3) (no window/document needed) and assert both items have non-empty clientMutationId values and that the URLs are '/api/runs/1/discoveries' and '/api/runs/1/choice-groups/2/select'.

Verify with:
node --test tests/client/run_sync.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: open the app over a plain-HTTP LAN address (non-secure origin), tap a mystery POI marker → discovery POST succeeds (no "crypto.randomUUID is not a function" error) and the queued item has a client_mutation_id.

### Step 44: Parent "Open Parent Manager" in no-active-run card (4.9)
Depends on: none
Commit: fix(parent): show Open Parent Manager button when a parent views an empty child view

Prompt (New Chat):
```text
In /workspaces/van-explorer, renderNoActiveRun in run_adapter.js supports a parent option but main.js calls it without arguments, so a parent in Child View with no active run has no way back.

Read src/services/run_adapter.js lines 180-193; src/main.js lines 131-150 (runChildApp start) and 632-658 (startChildApp); src/app_bootstrap.js lines 196-210 (enterChildView) and 150-200 (renderRoute/navigate).

Change src/main.js:
1. Change `async function runChildApp()` to `async function runChildApp(options = {})` and the renderNoActiveRun call (~line 147) to `renderNoActiveRun(document.getElementById('map') || document.body, { isParent: options.isParent === true, onOpenParent: options.onOpenParent });`.
2. Change `export function startChildApp()` to `export function startChildApp(options = {})` and pass options to runChildApp(options) when creating childAppPromise (the one-shot guard stays; first call wins).
Change src/app_bootstrap.js enterChildView: change `await startChildApp();` to `await startChildApp({ isParent: currentUser && currentUser.role === 'parent', onOpenParent: () => navigate('#/parent') });`.
Do not change renderNoActiveRun itself or the hash routing.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: as a parent with no active run, click Child View → the "No active trip started yet" card shows "Open Parent Manager"; click it → Parent Manager opens. As a child, no such button appears.

### Step 45: Trip editor omits empty `sort_order` (4.9)
Depends on: none
Commit: fix(parent): omit empty sort order from the trip metadata request

Prompt (New Chat):
```text
In /workspaces/van-explorer, clearing "Sort Order" in trip_editor.js sends `sort_order: null`, which the server rejects (validateTripInput requires an integer) with a generic 400.

Read src/parent/trip_editor.js lines 185-224 (form submit handler).

Change src/parent/trip_editor.js only: in the submit handler, build `const body = { name: nameInput.value.trim(), description: descInput.value.trim() };` and only add `body.sort_order = Number(sortOrderRaw)` when `sortOrderRaw !== ''`. Keep the existing validation (name required; when sortOrderRaw is non-empty and not a finite number show 'Sort order must be a number.'). Do not change applyTrip or markup.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: in the trip editor clear Sort Order and click Save → "Saved ✓" (no 400); enter a non-number (type text is number input) or invalid value → inline error; existing sort order unchanged after an empty save.

### Step 46: Time-ref editor duplicate listener (4.9)
Depends on: none
Commit: fix(parent): avoid stacking time-reference click listeners across reloads

Prompt (New Chat):
```text
In /workspaces/van-explorer, renderTimeRefEditor adds container.addEventListener('click', ...) on the shared #time-ref-editor-slot element every time trip_editor.reload() re-mounts it, so listeners accumulate.

Read src/parent/time_ref_editor.js lines 210-233; src/parent/trip_editor.js lines 272-296 (reload/mount).

Change src/parent/time_ref_editor.js only: replace the `container.addEventListener('click', (event) => { ... });` block (~lines 220-227) with a property handler `container.onclick = (event) => { ... };` keeping the body identical (it handles [data-cancel]). Leave the addForm/list/toggleBtn listeners as they are (they attach to fresh child elements created by container.innerHTML).

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: in the trip editor save a stop or time reference several times (each save reloads the editor), then open the Time References "+ Add" panel and click Cancel once → it closes once (not flickering/reopening).

### Step 47: `offline_store.clearAll()` + test (4.8)
Depends on: none
Commit: feat(client): add clearAll to the IndexedDB offline store

Prompt (New Chat):
```text
In /workspaces/van-explorer, the offline IndexedDB store has no way to clear both the cached active run and the queued mutation outbox (needed on logout).

Read src/services/offline_store.js lines 58-105; tests/client/offline_store.test.js lines 152-200 (makeStore and clearActiveRun test).

Change src/services/offline_store.js: add `async function clearAll() { await clearActiveRun(); await withStore(OUTBOX, 'readwrite', (s) => (s.clear ? s.clear() : s.delete(1)), true); }` and include `clearAll` in the returned object.
Keep all existing functions unchanged.

Update tests/client/offline_store.test.js: add a test that saves an active run and enqueues two mutations, calls store.clearAll(), then asserts loadActiveRun() === null, listMutations() is [] and countMutations() is 0.

Verify with:
node --test tests/client/offline_store.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: none beyond tests.

### Step 48: Logout clears cached run/outbox and cached images (4.8)
Depends on: Step 47
Commit: fix(auth): clear cached run data and cached images on logout

Prompt (New Chat):
```text
In /workspaces/van-explorer, logout leaves the previous session's cached active run, queued mutations and cached /api/images responses on the device, so the next user sees/queues stale data.

Read src/app_bootstrap.js lines 329-347 (handleLogout) and 1-40 (imports); src/services/offline_store.js lines 37-60 (createOfflineStore factory).

Change src/app_bootstrap.js only: in handleLogout, immediately after `await requestLogout();` add two best-effort cleanups (each in its own try/catch that swallows errors):
1. `const { createOfflineStore } = await import('./services/offline_store.js'); await createOfflineStore().clearAll();`
2. If `typeof caches !== 'undefined'`: for each cache name from `await caches.keys()`, open it (`const cache = await caches.open(name)`), iterate `await cache.keys()`, and for each request whose `new URL(req.url).pathname.startsWith('/api/images/')` call `await cache.delete(req)`.
Keep the rest of handleLogout unchanged (it still resets state, hash, shows login). Do not touch other functions.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: log in as a child, load the run and open a POI image (so they are cached), log out, log in as parent (or inspect DevTools → Application): IndexedDB `van_explorer_v2` has no cached run or outbox entries and Cache Storage has no `/api/images/…` entries; then log in as a child while offline → the "No active trip" fallback shows instead of the previous child's cached run.

### Step 49: Service worker images network-first/cache-fallback (4.8, 1.2)
Depends on: none
Commit: fix(sw): serve images network-first with cache fallback and tolerate cache errors

Prompt (New Chat):
```text
In /workspaces/van-explorer, the production service worker treats GET /api/images/* as cache-first, calls cache.put on redirected responses without try/catch, and serves stale/deleted images forever.

Read service-worker.js lines 58-140 (CDN_HOSTS, isImageRequest, isCacheFirstRequest, cacheFirst, install/activate/fetch).

Change service-worker.js only:
1. Add `async function networkFirstImage(request)`:
   - open CACHE_NAME; try `const response = await fetch(request);` if (response && response.ok && !response.redirected) { try { await cache.put(request, response.clone()); } catch { /* ignore cache write errors */ } } return response;
   - in catch: `const cached = await cache.match(request); if (cached) return cached; throw err;` (use the caught error).
2. In cacheFirst, guard cache.put in try/catch and only cache when `response.ok && !response.redirected` or `response.type === 'opaque'` (keep existing opaque handling).
3. In isCacheFirstRequest remove the `if (isImageRequest(url)) return true;` line.
4. In the fetch handler, right after the `/api/*` network-only check (the block that returns early for origin /api/ non-image requests), add: if (isImageRequest(url)) { event.respondWith(networkFirstImage(request)); return; }
Keep APP_SHELL, CACHE_NAME, CDN_HOSTS, install/activate and the rest of the fetch logic unchanged.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: with a production build (service worker active): load a run with a local image and an external image URL; the external image displays; then go offline and reload → the previously viewed local image still displays from cache; delete an image in Parent Manager and reload the child card → the image is gone (not served stale); the console shows no cache.put errors.

### Step 50: `/service-worker.js` `Cache-Control: no-cache` (4.8)
Depends on: none
Commit: fix(server): serve the service worker script with no-cache headers

Prompt (New Chat):
```text
In /workspaces/van-explorer, GET /service-worker.js is served with default caching, delaying updates to the worker script.

Read server/app.js lines 146-156 (static front end routes including /service-worker.js); tests/server/static.test.js lines 52-56.

Change server/app.js: in the `/service-worker.js` handler set `res.setHeader('Cache-Control', 'no-cache');` before `res.sendFile(...)`.
Update tests/server/static.test.js: in the existing `GET /service-worker.js returns 200` test also assert the response cache-control header includes 'no-cache'.

Verify with:
node --test tests/server/static.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: after `npm run build`, a normal reload of the production app picks up the updated service worker without a manual cache clear.

## G. Address search (Photon) & OSM tiles

### Step 51: Photon suggestions service + endpoint + tests (KB2)
Depends on: none
Commit: feat(geocode): add server-side Photon type-ahead suggestions endpoint

Prompt (New Chat):
```text
In /workspaces/van-explorer, add type-ahead address suggestions via Photon (search-as-you-type API, public demo server https://photon.komoot.io/api, configurable for self-hosting). Photon returns GeoJSON FeatureCollection: geometry.coordinates is [lng, lat]; properties include name, housenumber, street, postcode, city, district, county, state, country.

Read server/config.js lines 40-64; server/services/geocode_service.js whole file (116 lines); server/routes/trip_routes.js lines 53-79 (/api/geocode route and router options).

Change server/config.js: add to the config object `photonUrl: envString('PHOTON_URL', 'https://photon.komoot.io/api'),` (with a short comment that it is server-side only and can point at a self-hosted Photon instance).

Change server/services/geocode_service.js:
1. Add `import config from '../config.js';` and accept `photonUrl = config.photonUrl` in createGeocodeService options (keep fetchFn/userAgent defaults).
2. Add `function normalizePhotonFeature(f)` returning { display_name, lat, lng, city, county, state }:
   - coords from f.geometry.coordinates; lat = Number(coords[1]), lng = Number(coords[0]);
   - p = f.properties || {}; streetLine = [p.housenumber, p.street].filter(Boolean).join(' ');
   - parts = [p.name, streetLine, p.postcode, p.city, p.state, p.country].filter((v, i, a) => v && a.indexOf(v) === i); display_name = parts.join(', ');
   - city: p.city || p.locality || p.district || ''; county: p.county || ''; state: p.state || ''.
3. Add `async function suggestAddress(query)`:
   - same input validation as searchAddress (non-empty string after trim, length <= MAX_QUERY_LENGTH) throwing ApiError.badRequest('q', ...);
   - cache key = 'photon:' + trimmed.toLowerCase(), reuse the existing cacheGet/cacheSet LRU;
   - fetch `${photonUrl.replace(/\/+$/, '')}?q=${encodeURIComponent(trimmed)}&limit=5&lang=en` with headers { 'User-Agent': userAgent, 'Accept-Language': 'en' };
   - any fetch error, non-ok response, JSON parse error, or body without an Array `features` → throw new ApiError(503, 'geocoding_unavailable');
   - map features through normalizePhotonFeature, filter to finite lat/lng, slice(0, 5), cache and return.
   Leave searchAddress (Nominatim, 1100 ms queue) unchanged.
4. Return { searchAddress, suggestAddress }.

Change server/routes/trip_routes.js: add a route matching the existing /api/geocode handler, at `GET /api/geocode/suggest` with requireParent, validating `q` exactly like /api/geocode (400 field q when missing/empty) and returning `{ results: await geocode.suggestAddress(q) }`. Update the router options JSDoc to mention suggestAddress.

Update tests/server/geocode_service.test.js: add a describe 'suggestAddress' with a mock fetchFn returning `{ ok: true, json: async () => ({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [-89.6501, 39.7817] }, properties: { name: 'Springfield', street: 'Main Street', housenumber: '1', city: 'Springfield', county: 'Sangamon', state: 'Illinois', country: 'United States' } }, { type: 'Feature', geometry: { type: 'Point', coordinates: [-89.4, 38.8] }, properties: { city: 'Greenville', town: 'x', state: 'Illinois' } }] }) }` and options photonUrl 'https://photon.test/api'. Assert: URL is `https://photon.test/api?q=Springfield&limit=5&lang=en`; first result lat/lng/display_name/city/county/state; cache hit does not fetch twice; blank/overlong query → 400 field q without fetching; upstream failure/throws/non-ok/non-FeatureCollection → 503 geocoding_unavailable.
In tests/server/trip_routes.test.js add two tests at the end: GET /api/geocode/suggest as child1Token → 403; GET /api/geocode/suggest with no q as parent1Token → 400.

Verify with:
node --test tests/server/geocode_service.test.js tests/server/trip_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: as parent `curl -H "Authorization: Bearer <parent token>" "http://localhost:3000/api/geocode/suggest?q=Spring"` returns `{ results: [...] }`; as child returns 403; `PHOTON_URL` in `.env` changes the upstream host.

### Step 52: `apiGet` AbortSignal support + test (KB2)
Depends on: Step 3
Commit: feat(client): allow aborting GET requests via AbortSignal

Prompt (New Chat):
```text
In /workspaces/van-explorer, api_client.js has no way to pass an AbortSignal, which the address type-ahead needs to cancel outdated requests.

Read src/services/api_client.js lines 81-160; tests/client/api_client.test.js (added earlier for uploads).

Change src/services/api_client.js:
1. In request(store, method, path, body, { json = true, multipart = false, signal } = {}), add `signal` to the fetch options object when provided (e.g. `if (signal) options.signal = signal;`).
2. In the fetch try/catch, rethrow AbortError unchanged: at the start of the catch block, `if (err && err.name === 'AbortError') throw err;` before creating ApiClientError(0, { error: 'network_error' }).
3. In createApiClient change the GET helper to `get: (path, options) => request(store, 'GET', path, undefined, options ?? {})` and change the exported `apiGet` to `export function apiGet(path, options) { return client.get(path, options); }` (no caller passes a body to apiGet; leave post/patch/del/upload unchanged).

Update tests/client/api_client.test.js: add tests that (with a stubbed globalThis.fetch):
- apiGet('/api/x', { signal }) passes the same signal object as options.signal to fetch;
- when fetch rejects with an error whose name is 'AbortError', apiGet rejects with that same error (name 'AbortError'), not ApiClientError.
Restore fetch in finally as in the existing tests.

Verify with:
node --test tests/client/api_client.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: none beyond tests.

### Step 53: `address_search.js` helper + tests (KB2)
Depends on: Step 52
Commit: feat(parent): add debounced cached address-suggestion controller

Prompt (New Chat):
```text
In /workspaces/van-explorer, add a reusable client helper for type-ahead address suggestions (used by the map picker and the live-run unplanned stop form): debounce, minimum 3 characters, cache repeat queries, cancel outdated requests.

Read src/parent/map_picker.js lines 82-120 (existing search for style) and src/services/api_client.js (apiGet(path, options) accepts { signal }).

Create src/parent/address_search.js exporting:
1. `export const MIN_QUERY_LENGTH = 3;` and `export const DEFAULT_DEBOUNCE_MS = 350;`
2. `export function createSuggestionController({ fetchSuggestions, onResults, minLength = MIN_QUERY_LENGTH, debounceMs = DEFAULT_DEBOUNCE_MS, setTimer = setTimeout, clearTimer = clearTimeout } = {})`:
   - throw TypeError if fetchSuggestions or onResults is not a function;
   - local `cache = new Map()`, `timer = null`, `controller = null`, `seq = 0`;
   - `function cancel()`: clear the pending timer if set (clearTimer), abort the controller if set, set timer/controller to null, and increment `seq`;
   - `function onInput(rawValue)`: const query = String(rawValue ?? '').trim(); call cancel(); if (query.length < minLength) { onResults([]); return; } const key = query.toLowerCase(); if (cache.has(key)) { onResults(cache.get(key)); return; } const mySeq = seq; schedule timer = setTimer(async () => { timer = null; const myController = (typeof AbortController !== 'undefined') ? new AbortController() : null; controller = myController; try { const results = await fetchSuggestions(query, myController ? myController.signal : undefined); if (mySeq !== seq) return; const list = Array.isArray(results) ? results : []; cache.set(key, list); onResults(list); } catch (err) { if (err && err.name === 'AbortError') return; if (mySeq === seq) onResults([]); } finally { if (controller === myController) controller = null; } }, debounceMs);
   - return { onInput, cancel }.
3. `export function attachAddressSearch({ input, resultsEl, onPick, renderLabel = (r) => r.display_name || `${r.lat}, ${r.lng}`, ...controllerOptions } = {})`:
   - creates a controller with fetchSuggestions = (query, signal) => apiGet('/api/geocode/suggest?q=' + encodeURIComponent(query), signal ? { signal } : undefined).then((data) => (data && Array.isArray(data.results) ? data.results : [])) (import apiGet from '../services/api_client.js') and an onResults callback that clears resultsEl with replaceChildren(), then for each result with finite numeric lat/lng appends a `<button type="button">` whose textContent is renderLabel(result) and whose click handler clears the results and calls onPick(result);
   - listens to `input` 'input' events and calls controller.onInput(input.value);
   - returns { clear: () => { resultsEl.replaceChildren(); controller.cancel(); } }.

Create tests/client/address_search.test.js (node:test + node:assert/strict) testing createSuggestionController with a manual timer stub (`setTimer` pushes { fn, ms } and returns an id; `clearTimer` marks it cleared):
- fewer than 3 chars ('Sp') calls onResults([]) and schedules no timer;
- 'Spr' schedules one timer with debounceMs; running `await timers[0].fn()` calls onResults with the fetched list;
- repeating 'Spr' (or '  spr  ') afterwards calls onResults immediately from cache and schedules no new timer;
- outdated request: fetchSuggestions for 'Spr' returns a promise resolved later; after firing timer 1, call onInput('Spri') (assert the first signal became aborted), fire timer 2 whose fetch resolves ['second'], then resolve the first promise with ['first'] — onResults must be called with ['second'] and never with ['first'];
- non-abort fetch error calls onResults([]).

Verify with:
node --test tests/client/address_search.test.js
node --test tests/client/api_client.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: none beyond tests (UI wiring lands in the next two steps).

### Step 54: Map picker type-ahead (KB2)
Depends on: Step 53
Commit: feat(parent): add type-ahead address suggestions to the map picker

Prompt (New Chat):
```text
In /workspaces/van-explorer, the map picker (src/parent/map_picker.js) only searches on Search/Enter (Nominatim via /api/geocode). Add type-ahead Photon suggestions through the new attachAddressSearch helper while keeping the explicit Search button and the city/county/state autofill.

Read src/parent/map_picker.js whole file (155 lines); src/parent/address_search.js (attachAddressSearch).

Change src/parent/map_picker.js:
1. Import `{ attachAddressSearch }` from "./address_search.js".
2. After the `updateReadout()` definition (~line 80, i.e. once map, marker, position, selectedPlace and updateReadout exist), create the suggestion helper:
   const suggestions = attachAddressSearch({
     input: searchInput,
     resultsEl,
     onPick: (result) => {
       selectedPlace = { city: result.city || "", county: result.county || "", state: result.state || "" };
       position.lat = result.lat;
       position.lng = result.lng;
       marker.setLatLng([result.lat, result.lng]);
       map.setView([result.lat, result.lng], 14);
       updateReadout();
     },
   });
3. Keep runSearch, the Search button click and the Enter key handler using GET /api/geocode unchanged (explicit searches still use Nominatim). Call suggestions.clear() at the start of runSearch so suggestion results are replaced.
4. In close(), call suggestions.clear() before removing the map/overlay.
Do not change the tile layer, the marker drag/click handlers or useBtn behaviour.

Verify with:
node --test tests/client/address_search.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: open Pick Coordinates from a stop or POI form; type at least 3 characters and pause → suggestion buttons appear; typing quickly cancels older requests (Network tab shows aborted `/api/geocode/suggest` requests); clicking a suggestion moves the marker/readout, and "Use Coordinates" fills city/county/state in the stop form; pressing Search or Enter still returns Nominatim results.

### Step 55: Live-run unplanned stop address search + map picker (KB2, 4.9)
Depends on: Steps 35, 53, 54
Commit: feat(parent): add address search and map picker to the unplanned stop form

Prompt (New Chat):
```text
In /workspaces/van-explorer, the live run panel's "Add Unplanned Stop" form has only raw lat/lng inputs. Add type-ahead address suggestions (attachAddressSearch) and a "Pick on Map" button (openCoordinatePicker) that fill the lat/lng inputs.

Read src/parent/live_run_panel.js lines 18-24 (imports), 71-86 (the `.lvr-add` section markup), 93-110 (render start), 188-214 (add form submit); src/parent/map_picker.js lines 14-20 (openCoordinatePicker signature); src/parent/address_search.js.

Change src/parent/live_run_panel.js:
1. Import { attachAddressSearch } from './address_search.js' and { openCoordinatePicker } from './map_picker.js'.
2. In the `.lvr-add__form` markup, before the Name label, add:
   <label>Search address <input type="search" name="addr_query" placeholder="Search address or place…" autocomplete="off"></label>
   <div class="lvr-add__results"></div>
   and after the Latitude/Longitude labels add:
   <button type="button" class="lvr-btn" data-pick>Pick on Map</button>
3. After `container.innerHTML = panelHtml(run);` (line ~108) find `const addForm = container.querySelector('.lvr-add__form');` (create a variable if not present) and wire:
   const suggestions = attachAddressSearch({
     input: container.querySelector('.lvr-add__form [name="addr_query"]'),
     resultsEl: container.querySelector('.lvr-add__results'),
     onPick: (result) => {
       addForm.elements.lat.value = result.lat;
       addForm.elements.lng.value = result.lng;
     },
   });
   (guard: only call if both elements exist).
4. In the container click handler (assigned via container.onclick) add, before the existing `button[data-back], button[data-status], button[data-skip]` lookup:
   const pickBtn = event.target.closest('[data-pick]');
   if (pickBtn && pickBtn.closest('.lvr-add__form')) {
     const pickedForm = pickBtn.closest('.lvr-add__form');
     openCoordinatePicker({
       lat: pickedForm.elements.lat.value !== '' ? Number(pickedForm.elements.lat.value) : null,
       lng: pickedForm.elements.lng.value !== '' ? Number(pickedForm.elements.lng.value) : null,
       onPick: (p) => { pickedForm.elements.lat.value = p.lat; pickedForm.elements.lng.value = p.lng; },
     });
     return;
   }
5. In the add-form submit handler call suggestions.clear() after a successful add (before re-rendering).
Do not change the skip/pause/respond handlers or the PATCH payload shape.

Verify with:
node --test tests/client/address_search.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: in the live run panel type an address in "Add Unplanned Stop" → suggestions appear after a pause; clicking one fills latitude/longitude; "Pick on Map" opens the picker and its coordinates fill the inputs; the added stop appears on the child map after the next poll.

### Step 56: Configurable tile URL — server config + `/api/config` (5.9)
Depends on: none
Commit: feat(config): expose a configurable OSM tile URL template via /api/config

Prompt (New Chat):
```text
In /workspaces/van-explorer the OSM tile URL is hard-coded in the client. Add a configurable server setting and expose it in /api/config (never secrets).

Read server/config.js lines 40-64; server/app.js lines 122-128 (GET /api/config); tests/server/auth_routes.test.js lines 226-234 (GET /api/config test).

Change server/config.js: add `tileUrl: envString('TILE_URL', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'),` with a short comment: must be an OSM-compliant URL template; default is the canonical tile.openstreetmap.org host (see tile usage policy); public config value.
Change server/app.js GET /api/config: respond with `{ env: config.env, appVersion, tileUrl: config.tileUrl }`. Do not expose any other config values.

Update tests/server/auth_routes.test.js GET /api/config test: also assert res.body.tileUrl is a string containing '{z}' and that no key named googleRoutesApiKey or photonUrl exists in res.body.

Verify with:
node --test tests/server/auth_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: `curl http://localhost:3000/api/config` shows `tileUrl`; setting `TILE_URL` in `.env` changes the returned value after a restart.

### Step 57: Configurable tile URL — client + canonical URL (5.9)
Depends on: Step 56
Commit: fix(client): use the configurable canonical OSM tile URL on all maps

Prompt (New Chat):
```text
In /workspaces/van-explorer, map_service.js uses `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png` (subdomain form, not the canonical policy URL) and map_picker.js hard-codes tile.openstreetmap.org. Make both read the tile config loaded from /api/config.

Read server/app.js lines 122-128 (/api/config response); src/services/map_service.js lines 15-24 (initMap); src/parent/map_picker.js lines 64-70 (tile layer); src/app_bootstrap.js lines 33-39 (imports) and 446-460 (DOMContentLoaded); service-worker.js lines 18-57 (APP_SHELL).

Create src/services/map_config.js exporting:
- `DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'` and `DEFAULT_TILE_ATTRIBUTION = '&copy; OpenStreetMap contributors'`;
- `getTileConfig()` returning the current { url, attribution } (starts at the defaults);
- `setTileConfig({ url, attribution })` that accepts a url containing '{z}' and optional attribution, otherwise keeps current values;
- `async function loadMapConfig()` that calls `apiGet('/api/config')` (import from './api_client.js'), applies cfg.tileUrl when it is a string containing '{z}', swallows errors keeping defaults, and returns getTileConfig().

Change src/services/map_service.js initMap: replace the hard-coded L.tileLayer call with `const tile = getTileConfig(); L.tileLayer(tile.url, { attribution: tile.attribution }).addTo(map);` (import getTileConfig from './map_config.js'; keep the rest of initMap unchanged).
Change src/parent/map_picker.js: replace its L.tileLayer call with the same getTileConfig() url/attribution while keeping `maxZoom: 19`.
Change src/app_bootstrap.js: import { loadMapConfig } from './services/map_config.js' and in the DOMContentLoaded handler call `loadMapConfig().catch((e) => console.warn('loadMapConfig failed:', e));` next to the existing loadAndApplyTheme call.
Change service-worker.js: add './src/services/map_config.js' to APP_SHELL (sorted with the other services entries).

Create tests/client/map_config.test.js (node:test + node:assert/strict): getTileConfig() default url is exactly 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'; setTileConfig({ url: 'https://tiles.example/{z}/{x}/{y}.png' }) updates it; setTileConfig({ url: 'no-template' }) keeps the previous url; loadMapConfig() with a stubbed globalThis.fetch returning a JSON body { env: 'test', appVersion: '1', tileUrl: 'https://custom.example/{z}/{x}/{y}.png' } updates the config, and a failing fetch keeps the previous url (restore fetch and reset setTileConfig({ url: DEFAULT_TILE_URL }) in finally).

Verify with:
node --test tests/client/map_config.test.js tests/server/service_worker_shell.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: with the default config the Network tab shows tile requests to `https://tile.openstreetmap.org/...` (no `a/b/c.` subdomains) and the attribution "© OpenStreetMap contributors" is visible on both the child map and the picker map; with `TILE_URL` set to another template the maps request that template.

### Step 58: Configurable geocode User-Agent (4.9)
Depends on: Step 51
Commit: feat(config): make the upstream geocoder User-Agent configurable

Prompt (New Chat):
```text
In /workspaces/van-explorer, the Nominatim User-Agent has no contact info (Nominatim policy requires a valid contact). Make it configurable via the environment while keeping the current default.

Read server/config.js lines 40-64; server/services/geocode_service.js lines 30-45; tests/server/geocode_service.test.js lines 45-62.

Change server/config.js: add `geocodeUserAgent: envString('GEOCODE_USER_AGENT', 'VanExplorer/2.0 (self-hosted road-trip app)'),` with a comment that Nominatim asks for a contact URL/email here.
Change server/services/geocode_service.js: import config from '../config.js' (already imported from Step 51) and change the createGeocodeService default option to `userAgent = config.geocodeUserAgent` (keep the option override for tests).

Verify with:
node --test tests/server/geocode_service.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: start the server with `GEOCODE_USER_AGENT='VanExplorer/2.0 (+https://example.org; contact: you@example.org)'` and perform a map-picker Search → the request to Nominatim carries that User-Agent (check logs/proxy or set a local override). Docs note added in Step 67.

## H. Cleanup & tests

### Step 59: Remove Polyline CDN script and unused route helpers (2.6, 4.9)
Depends on: Steps 10, 11
Commit: chore(client): drop unused polyline CDN script and dead map helpers

Prompt (New Chat):
```text
In /workspaces/van-explorer, index.html loads polyline-encoded from jsDelivr but only the unused drawRoute helper uses it; map_service.js also has unused/unsafe drawLegMarkers/drawLegRoute/getLegRouteCoordinates, and main.js has unused helpers.

Read index.html lines 50-59; server/app.js lines 76-96 (CSP); service-worker.js lines 58-75 (CDN_HOSTS); src/services/map_service.js whole file; src/main.js lines 1-10 and 55-63.

Change index.html: delete the `<script src="https://cdn.jsdelivr.net/npm/polyline-encoded@0.0.9/Polyline.encoded.js"></script>` line.
Change service-worker.js: remove 'cdn.jsdelivr.net' from CDN_HOSTS (keep unpkg.com).
Change server/app.js: remove 'https://cdn.jsdelivr.net' from the script-src CSP directive (keep unpkg.com).
Change src/services/map_service.js: delete the functions drawRoute, drawLegRoute, getLegRouteCoordinates and drawLegMarkers entirely (they are unused; drawLegMarkers also referenced undeclared variables). Keep clearMarkers, fitToLeg, initMap, markAsDiscovered, updateVanMarker, refreshPoiMarkers and updateMapView working exactly as before. Check nothing remaining references removed helpers.
Change src/main.js: on line 1 remove clearMarkers, drawLegMarkers and drawRoute from the map_service import (keep initMap, refreshPoiMarkers, updateVanMarker, markAsDiscovered, updateMapView, fitToLeg, setCurrentVanCoords); delete the unused `getLegPoints` function (~lines 59-62).

Update tests/server/static.test.js: add a test that GET '/' text does not contain 'polyline-encoded' or 'cdn.jsdelivr.net', and that the content-security-policy script-src does not include 'cdn.jsdelivr.net'.

Verify with:
node --test tests/server/static.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: child and parent views load with no console errors; Leaflet and OSM tiles still work; no jsDelivr request in the Network tab.

### Step 60: Remove debug logs and hard-coded debug block (4.9)
Depends on: Step 59
Commit: chore(client): remove debug logging and hard-coded POI debug block

Prompt (New Chat):
```text
In /workspaces/van-explorer, production client files ship debug console.log calls and a hard-coded 'poi-kings-island' lookup in main.js.

Read src/main.js whole file (console.log calls around lines 295, 409-411, 439, 494-499 and 581), src/services/map_service.js (console.log calls around lines 223, 239 and 316), src/ui/location_card.js (console.log around line 175).

Change these three files only: delete every `console.log(...)` statement and the hard-coded block in main.js:
  const ki = data.pois.find(p => p.id === 'poi-kings-island');
  if (ki) { ... }
Keep all console.warn / console.error calls, all logic and markup unchanged.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: run the child view and parent editor with the console open — normal warnings/errors still appear but no per-tick debug spam.

### Step 61: Remove legacy modules and Jest remnants (4.9, 5.5)
Depends on: Step 59
Commit: chore(repo): remove unused legacy modules and Jest leftovers

Prompt (New Chat):
```text
In /workspaces/van-explorer, legacy V1 modules (src/data_loader.js, src/model/Location.js, src/model/Trip.js, src/model/TripSchema.js) are shipped and precached but unused, and broken Jest leftovers remain (jest.config.js, babel.config.js, tests/setup.js, legacy root tests). jest is not installed; the suite runs with node --test.

First verify with grep that nothing under src/ or server/ imports data_loader, model/Location.js, model/Trip.js or model/TripSchema.js (src/model/Constants.js IS used by poi_editor.js — keep it).

Delete these files: src/data_loader.js, src/model/Location.js, src/model/Trip.js, src/model/TripSchema.js, tests/data_loader.test.js, tests/Location.test.js, tests/Trip.test.js, tests/TripSchema.test.js, tests/location_card.test.js, tests/location_service.test.js, jest.config.js, babel.config.js, tests/setup.js.
Change package.json: update the "test" script to `node --test tests/server/*.test.js tests/shared/*.test.js tests/client/*.test.js` (drop the tests/data_loader.test.js entry). Do not change dependencies.
Change service-worker.js: remove './src/data_loader.js', './src/model/Location.js', './src/model/Trip.js' and './src/model/TripSchema.js' from APP_SHELL (keep './src/model/Constants.js').

Verify with:
node --test tests/server/service_worker_shell.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: `npm test` still passes (test count drops only by the removed legacy file); production app still boots and the service worker installs (no 404 precache entries).

### Step 62: Fix missing `});` in two test files; rename trip-list test (7, 2.1)
Depends on: Step 51
Commit: test: fix nested test blocks and document single-family trip reads

Prompt (New Chat):
```text
In /workspaces/van-explorer, two test files are missing a closing `});`, nesting later tests inside an earlier test callback; and a trip-list test name claims ownership scoping that does not exist (single-family app).

Read tests/client/sync_service.test.js lines 67-95 and 275-284; tests/server/trip_routes.test.js lines 80-90 and 224-246.

Change tests/client/sync_service.test.js: add a closing `});` after the first test's attempt block (right after the `);` that closes the third `assert.throws(...)`, ~line 77), and delete the now-extra final `});` at the end of the file. Result: each top-level test(...) has exactly one closing `});`.
Change tests/server/trip_routes.test.js: add a closing `});` after `assert.equal(res.status, 401);` (~line 228) so the 'unauthenticated requests are rejected (401)' test closes, and delete the now-extra final `});` (~line 245). Also rename the test `'GET /api/trips lists trips for the owner'` to `'GET /api/trips lists trips for any authenticated user (single-family mode)'` and add an assertion that a GET /api/trips with child1Token also returns 200 and includes tripId.

Verify with:
node --test tests/client/sync_service.test.js
node --test tests/server/trip_routes.test.js
npm test
then finish and summarize. Do not commit.
```
Manual check: none beyond tests.

## I. Parent editor UX (known bug 3)

### Step 63: Stop editor form heading/toggle/scroll (KB3)
Depends on: none
Commit: fix(parent): make the stop editor add/edit form clearer

Prompt (New Chat):
```text
In /workspaces/van-explorer, the stop editor's Add/Edit form (src/parent/stop_editor.js) opens below the whole list with no heading, the toggle button label never changes, and the panel is not scrolled into view.

Read src/parent/stop_editor.js lines 42-60 (stopForm), 81-113 (renderStopEditor setup/openForm/toggle).

Change src/parent/stop_editor.js:
1. In stopForm(legs, editing) add a heading as the first child inside `<form class="pe-form__inner" ...>`: `<h4 class="pe-form__title">${editing ? 'Edit Stop' : 'Add Stop'}${editing ? ` — ${escapeHtml(editing.name || '')}` : ''}</h4>`.
2. In renderStopEditor, define an `updateToggle()` that sets toggleBtn.textContent to addPanel.hidden ? '+ Add Stop' : 'Close'; call it after initial render (when initialising), inside openForm, and whenever addPanel.hidden is set to true (toggle click, cancel click, after successful save).
3. In openForm(editing), after `addPanel.hidden = false;` add `addPanel.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); updateToggle();` (keep the existing focus() call).
Keep all other behaviour and markup unchanged.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: in the trip editor click "+ Add Stop" → the button changes to "Close", the panel scrolls into view and shows the "Add Stop" heading; click Edit on a stop → panel shows "Edit Stop — <name>"; clicking Close/Cancel restores the "+ Add Stop" label.

### Step 64: POI editor form heading/toggle/scroll (KB3)
Depends on: Step 63
Commit: fix(parent): make the POI editor add/edit form clearer

Prompt (New Chat):
```text
In /workspaces/van-explorer, the POI editor's Add/Edit form (src/parent/poi_editor.js) opens below the whole list with no heading, the toggle button label never changes, and the panel is not scrolled into view.

Read src/parent/poi_editor.js lines 46-68 (poiForm), 92-114 (renderPoiEditor setup/openForm/toggle).

Change src/parent/poi_editor.js:
1. In poiForm(trip, editing) add a heading as the first child inside `<form class="pe-form__inner" ...>`: `<h4 class="pe-form__title">${editing ? 'Edit POI' : 'Add POI'}${editing ? ` — ${escapeHtml(editing.name || '')}` : ''}</h4>`.
2. In renderPoiEditor, define an `updateToggle()` that sets the toggle button text to addPanel.hidden ? '+ Add POI' : 'Close'; call it after initial render, inside openForm, and wherever addPanel.hidden is set to true (toggle click, cancel click, after successful save).
3. In openForm(editing), after `addPanel.hidden = false;` add `addPanel.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); updateToggle();` (keep the existing focus() call).
Keep all other behaviour and markup unchanged.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: in the trip editor click "+ Add POI" → label becomes "Close", panel scrolls into view and shows "Add POI"; Edit shows "Edit POI — <name>"; Close/Cancel restores "+ Add POI".

### Step 65: Stops/POIs section headings + distinct add-panel CSS (KB3)
Depends on: Steps 63, 64
Commit: style(parent): separate editor form panel and add Stops/POIs section headings

Prompt (New Chat):
```text
In /workspaces/van-explorer, the stop and POI editors are rendered inside anonymous wrapper divs with no section headings, and the .pe-add panel has nearly the same background/border as the cards, making forms hard to see.

Read src/parent/trip_editor.js lines 235-270 (mountStopPoiEditors); styles/parent.css lines 580-600 (.pe-status/.pe-add) and 983-1075 (card styles for comparison).

Change src/parent/trip_editor.js mountStopPoiEditors: create two heading elements before replaceChildren:
  const stopsHeading = document.createElement('h3'); stopsHeading.className = 'pe-section-title'; stopsHeading.textContent = 'Stops';
  const poisHeading = document.createElement('h3'); poisHeading.className = 'pe-section-title'; poisHeading.textContent = 'POIs';
and replace `stopPoiSlot.replaceChildren(stopsWrapper, poisWrapper);` with `stopPoiSlot.replaceChildren(stopsHeading, stopsWrapper, poisHeading, poisWrapper);`. Keep the render calls and slot population logic unchanged.

Change styles/parent.css:
1. Replace the `.pe-add` rule (lines 586-592) with a clearly distinct panel style:
.pe-add { margin-top: 14px; padding: 14px; background: #eef2ff; border: 2px solid var(--pe-primary); border-radius: 8px; }
2. Append at the end of the file:
.pe-form__title { margin: 0 0 10px; font-size: 1rem; font-weight: 700; color: var(--pe-text); }
.pe-section-title { margin: 18px 0 8px; font-size: 1.1rem; font-weight: 700; color: var(--pe-text); }
Do not change other CSS rules or markup classes.

Verify with:
npm test
then finish and summarize. Do not commit.
```
Manual check: in the trip editor the "Stops" and "POIs" headings appear above their lists; clicking "+ Add Stop"/"+ Add POI" shows a visibly distinct tinted, thicker-bordered form panel with its heading.

## J. Documentation

### Step 66: Single-family security contract docs (5.2, 2.1)
Depends on: Steps 7, 13, 16, 17
Commit: docs: state the single-family trusted deployment security contract

Prompt (New Chat):
```text
In /workspaces/van-explorer, README.md, docs/architecture.md §26 and docs/spec-api.md claim or imply trip/image ownership isolation for reads that the code deliberately does not implement (single-family trusted homelab deployment, user decision: any authenticated family member may read trips, the active run and images; parent-only definition mutations still use owner checks; hidden POI data is hidden only in the UI until discovered; shared POI details are returned by /api/runs/active).

Read README.md lines 1-10 and 158-178; docs/architecture.md lines 755-772 (§26 Security); docs/spec-api.md lines 1-8 and 96-106.

Edit only the permission/ownership wording in these three files:
1. README.md line 7: keep the parent/child server-side authorization statement for definition mutations, but replace "trip/image ownership" style claims for reads with: this is a single-family, trusted-homelab deployment where any authenticated member of the family may read trips, the active run and its images; hidden POI names/details are hidden only in the UI until discovered. Update the Authentication paragraph (~line 162) the same way.
2. docs/architecture.md §26: replace "Trip ownership/access must be enforced by the server." with the explicit single-family contract (parent-only fragments of the API are enforced server-side; reads are shared by authenticated family members in this trusted single-family deployment; multi-family sharing remains future work per §22).
3. docs/spec-api.md: keep/align line 5 and the Conventions "Ownership" bullet (~line 100) to say single-family mode (any authenticated user can read trips, the active run and images; parent mutations require the owner; POST /api/runs/:id/route is allowed for any authenticated user; hidden POI data is returned in full and hidden by the client UI until discovery).
Do not change code, env tables or route tables in this step.

Verify with:
grep -n "ownership\\|single-family" README.md docs/architecture.md docs/spec-api.md | head -40
then finish and summarize. Do not commit.
```
Manual check: read the three updated sections to confirm they accurately describe the running app (child can read trips/images; child cannot mutate definitions; parent 2 cannot edit parent 1's trip).

### Step 67: README config, auth/proxy, tiles, structure (2.3, 5.1, 5.4, 5.6, 5.9)
Depends on: Steps 18, 22, 29, 40, 42, 48, 49, 51, 56, 58, 61
Commit: docs: document current configuration, proxy auth, Photon and OSM tiles

Prompt (New Chat):
```text
In /workspaces/van-explorer, bring README.md, .env.example and docker-compose.yml comments in line with the code after the fixes: SESSION_SECRET is gone (sessions are opaque DB rows), proxy mode must work with Authelia (Remote-User/Remote-Groups) and Authentik (X-authentik-username/X-authentik-groups), Photon type-ahead suggestions and OSM tile policy compliance are configurable.

Read README.md whole file (312 lines; key areas: 57, 86, 92-101, 132-190, 199-241); .env.example whole file (35 lines); docker-compose.yml lines 1-20.

Change README.md:
1. Line 57: remove the SESSION_SECRET instruction; say no signing secret is required (sessions are opaque tokens stored in the sessions table; cookie has Max-Age ~7 days).
2. Config table (~92-101): remove the SESSION_SECRET row; add rows: `PHOTON_URL` (Photon suggestions base URL, default `https://photon.komoot.io/api`; set to a self-hosted instance for heavy use), `TILE_URL` (OSM-compatible tile template, default `https://tile.openstreetmap.org/{z}/{x}/{y}.png`), `GEOCODE_USER_AGENT` (upstream geocoder User-Agent; Nominatim requires a contact URL/email). Update AUTH_MODE/TRUSTED_PROXY_IPS descriptions to mention both header sets.
3. Auth proxy section (~160-190): list Authelia headers `Remote-User`/`Remote-Groups` and Authentik headers `X-authentik-username`/`X-authentik-groups`; explain first-sight provisioning: an existing local account with the same username is linked (external_id set) and its role is synced from the groups header on every request; a username already linked to another external id gets a `<name>@proxy` shadow user. Keep the security requirements and add: for `AUTH_MODE=proxy|both`, publish the app port only to localhost or a proxy-only Docker network (e.g. `127.0.0.1:3000:3000` instead of `3000:3000`), have the proxy strip inbound Remote-*/X-authentik-* headers, and never list client IPs in TRUSTED_PROXY_IPS. Remove SESSION_SECRET from the example `.env` snippets (~138, 187).
4. Address search: add a short paragraph: map picker and live-run "Add Unplanned Stop" show type-ahead suggestions via GET /api/geocode/suggest (Photon, server-side, debounced/min 3 chars/cached/aborted); explicit Search/Enter still uses Nominatim via GET /api/geocode. Note the public Photon demo server is for occasional fair use — self-host and set PHOTON_URL for heavier use. Note `GEOCODE_USER_AGENT` should contain your contact per Nominatim policy.
5. OSM tiles: add a compliance paragraph: canonical `https://tile.openstreetmap.org/{z}/{x}/{y}.png` (configurable via TILE_URL), visible "© OpenStreetMap contributors" attribution, tiles are not precached or downloaded for offline use (only app shell and viewed images are cached), no bulk/prefetch downloading, browser HTTP caching headers respected, valid Referer sent (strict-origin-when-cross-origin).
6. Images: mention each image targets exactly one of stop/poi/choice; deleting a trip removes its image rows and files.
7. Project structure (~213-241): add `shared/` serving, `theme_service.js`, `theme_routes.js`, `geocode_service.js`, `theme_client.js`, `map_config.js`, `address_search.js`, `theme_editor.js`, migrations `0003_settings.sql`, `0004_images_exact_target.sql`, `0005_run_pois_status.sql`; remove `data_loader.js` and the legacy model files; update line 241's static allowlist to include `/shared`.
8. Geolocation note (~86): Demo Mode is manual only; on GPS loss the app keeps the last position, dead-reckons with a recent speed for at most 300 s, and otherwise shows "Waiting for GPS".

Change .env.example: remove the SESSION_SECRET block; add commented entries for PHOTON_URL (https://photon.komoot.io/api), TILE_URL (https://tile.openstreetmap.org/{z}/{x}/{y}.png) and GEOCODE_USER_AGENT (mention required contact for Nominatim); update the AUTH_MODE/TRUSTED_PROXY_IPS comments to list both header sets.
Change docker-compose.yml: add a comment above `ports:` showing `"127.0.0.1:3000:3000"` as the recommended binding when running behind a reverse proxy with AUTH_MODE=proxy|both (do not change the actual port mapping value).

Verify with:
grep -n "SESSION_SECRET" README.md .env.example docs/spec-api.md
grep -n "PHOTON_URL\\|TILE_URL\\|GEOCODE_USER_AGENT\\|X-authentik\\|at most 300" README.md .env.example
then finish and summarize. Do not commit.
```
Manual check: read the updated README sections and confirm they match your deployment (especially the proxy port binding instructions and the tile/Photon terms notes).

### Step 68: API spec updates (5.4, 5.3, 2.1, 5.1)
Depends on: Steps 18, 20, 21, 23, 28, 29, 30, 40, 51, 56, 58
Commit: docs(api): document theme/geocode endpoints, new config vars and error codes

Prompt (New Chat):
```text
In /workspaces/van-explorer, docs/spec-api.md is missing implemented routes/error codes and still lists removed settings.

Read docs/spec-api.md whole file (106 lines); server/routes/theme_routes.js lines 1-33; server/routes/trip_routes.js lines 65-79; server/app.js lines 28-52 (ApiError) and 122-128 (/api/config).

Change docs/spec-api.md only:
1. Environment Variables table: remove SESSION_SECRET; add PHOTON_URL, TILE_URL, GEOCODE_USER_AGENT with the defaults from server/config.js.
2. System & Auth: GET /api/config response is `env`, `appVersion`, `tileUrl` (never secrets); POST /api/auth/login: sets HttpOnly SameSite=Lax cookie with Max-Age (~7 days), Secure in production, plus Bearer token; failed logins are throttled per username+IP (5 failures per 15 minutes) returning `429 {"error":"too_many_requests"}`.
3. Add missing sections:
   - Geocode: `GET /api/geocode` (parent; `q` required; Nominatim results `{ results: [{display_name, lat, lng, city, county, state}] }`; 503 `geocoding_unavailable`) and `GET /api/geocode/suggest` (parent; same validation; Photon suggestions, same result shape).
   - Theme: `GET /api/theme` (public; `{ theme, presets, customPresets }`), `PUT /api/theme` (parent; body theme or `{theme}`; returns `{ theme }`), `POST /api/theme/presets` (parent; 201 `{ preset, customPresets }`), `DELETE /api/theme/presets/:id` (parent; 200 `{ customPresets }`).
4. Error conventions: add `429 {"error":"too_many_requests"}`; document `502 {"error":"routing_provider_error"}`, `503 {"error":"routing_unavailable"}` (route) and `503 {"error":"geocoding_unavailable"}` (geocode).
5. Images table: POST /api/images requires exactly ONE of stop_id/poi_id/choice_id (400 field `target` for zero or more than one); ext_url must be https (400 field `ext_url`); undecodable uploads return 400 field `image`; deleting a trip/stop/poi/choice cascades its image rows (trip deletion also removes files).
6. GET /api/runs/active response: POIs are returned in full (the UI hides undiscovered POI names/details until discovery); `run_pois.status` is `hidden|discovered`.
7. Runs: POST /api/trips/:id/runs ends any existing active/paused run (only one active run at a time); POST /api/runs/:id/route is allowed for any authenticated member; PATCH /api/runs/:id add/update stop edits validate fields (400 with field name/lat/lng) and leg ownership (`field: leg_id`); PATCH /api/runs/:id/state validates cur_leg/cur_stop belong to the run.
8. Ownership conventions bullet: keep the single-family wording (any authenticated user reads trips/active run/images; hidden POI data is client-hidden).

Verify with:
grep -n "theme\\|geocode\\|too_many_requests\\|routing_unavailable\\|PHOTON_URL" docs/spec-api.md | head -40
then finish and summarize. Do not commit.
```
Manual check: compare documented routes/status codes against `server/routes/*.js`.

### Step 69: DB spec updates (5.3, 5.5, 5.6, 5.10)
Depends on: Steps 28, 30, 61
Commit: docs(db): update schema spec for exact image targets, statuses and migrations

Prompt (New Chat):
```text
In /workspaces/van-explorer, docs/spec-db.md still says the images CHECK is "at most one", lists the `revealed` status, says tests use Jest, and lists only migrations 0001/0002.

Read docs/spec-db.md whole file (81 lines); list files in server/db/migrations/.

Change docs/spec-db.md only:
1. §1 Target Layout (~line 13): list the migrations sequence `0001_init.sql, 0002_runs.sql, 0003_settings.sql, 0004_images_exact_target.sql, 0005_run_pois_status.sql`; line 20 change `tests/ # Jest: server API + shared (sqlite :memory:); no client framework` to `tests/ # node --test: server API (supertest, sqlite :memory:), shared helpers, client modules`.
2. §2 images line (~39): change `CHECK(at most one of stop|poi|choice set)` to `CHECK(exactly one of stop|poi|choice set); target FKs ON DELETE CASCADE (rows removed with their stop/poi/choice)`.
3. §3 run_pois (~54) and §4 Enums (~72): change `status [hidden|revealed|discovered]` to `status [hidden|discovered]`.
4. §5 Invariants: add bullets: only one active/paused run exists at a time; images must have exactly one target; hidden POI data is returned to authenticated clients and hidden by the UI until discovery (single-family trusted deployment).

Verify with:
grep -n "revealed\\|at most one\\|Jest\\|0004\\|exactly one" docs/spec-db.md
then finish and summarize. Do not commit.
```
Manual check: compare the doc against the applied schema (`node --input-type=module -e "import Database from 'better-sqlite3'; const db=new Database('./data/app.db'); console.log(db.prepare('SELECT filename FROM _migrations').all()); db.close()"`).

### Step 70: Architecture, build plan, Phase 12 verification (5.2, 5.7, 5.9, 4.6, 2.3)
Depends on: Steps 30, 40, 42, 49, 57, 66
Commit: docs: align architecture, build plan and Phase 12 verification with fixed behaviour

Prompt (New Chat):
```text
In /workspaces/van-explorer, docs/architecture.md, docs/build-plan.md and docs/phase12-verification.md still describe pre-fix behaviour.

Read docs/architecture.md lines 598-620 (§19) and 660-680 (§22); docs/build-plan.md lines 1-25; docs/phase12-verification.md lines 44-65 (Known behaviors), 109-150 (Scenario 2), 154-220 (Scenario 3), 260-320 (Scenario 5).

Change docs/architecture.md:
- §22 (~line 675): replace the sentence about no assumption of simultaneous active trips with: "At most one run is active at a time; starting a new run ends any existing active/paused run."
- §12/§13 (GPS loss / Dead Reckoning, ~410-455): add: the client keeps the last known position; dead reckoning is used only when a recent speed estimate exists, is capped at 300 s, and estimated positions never unlock discoveries; when it cannot run the client shows "Waiting for GPS"; Demo Mode is manual only.
- §19 (Connectivity): add a note that map tiles come from the configured OSM tile URL honouring the OSM tile usage policy (attribution, HTTP caching, no bulk/offline tile download).

Change docs/build-plan.md: add a short block right after the title: "## Implementation status note (2026-12-16): Phases 4-13 are largely implemented; checkboxes remain unticked pending rerunning the Phase 12 field verification after the review fixes. Do not tick boxes without recorded evidence." Do not change any existing checkbox.

Change docs/phase12-verification.md:
- Known behaviors item 1 (dead-reckoning bound): state that both the reusable driver and the child view cap dead reckoning at 300 s; the child view shows "Waiting for GPS" and Demo Mode is manual only.
- Scenario 2: POI steps/expected now say every current-leg POI shows a generic ❓ marker (⭐ once discovered) with no name/details however far away it is; tapping out of range shows the locked card, tapping within `unlock_radius_m` performs discovery and reveals name/details (works offline), no toast or label shows the name before discovery, and the server returns full POI data which the UI hides.
- Scenario 3: GPS loss expectations: last position kept, estimation only with recent speed up to 300 s, estimated positions are not synced as last_gps_at/last_lat/last_lng and do not unlock discoveries, "Waiting for GPS" shown afterwards.
- Scenario 5/6: note child-triggered route refresh is allowed (POST /api/runs/:id/route returns 200 for the child session).
Keep all checkboxes unchanged.

Verify with:
grep -n "300 s\\|Waiting for GPS\\|generic\\|single-family" docs/phase12-verification.md docs/architecture.md | head -20
then finish and summarize. Do not commit.
```
Manual check: read the changed sections and confirm they match the fixed app; rerun Phase 12 scenarios on your own schedule before ticking boxes.

## Finding → step mapping

| Finding | Step(s) or reason skipped |
| --- | --- |
| 1.1 `/shared/geo_utils.js` 404 | Steps 1, 2 (mount + precache + static test) |
| 1.2 upload always 400 | Step 3 (JSON Content-Type on multipart + revert no-op parser edit + `apiUpload` test) |
| 1.2 image-by-URL symptom (unconfirmed) | Step 4 diagnosis; hardened by Step 25 (https-only) and Step 49 (SW network-first images, skip redirects). The `leaflet.js.map` CSP message is harmless DevTools noise (noted in Step 4). |
| 2.1 reads not owner-scoped | Decision: single-family trusted deployment. Docs/tests aligned (Steps 66, 68, 62); hidden POI details hidden in the child UI only (Steps 7–14). No owner scoping added. |
| 2.2 children 403 on route refresh | Step 16 (drop owner-only check + real-service test) |
| 2.3 proxy auth edge cases / port 3000 | Steps 17 (collision adoption + role sync), 18 (Authentik headers), 67 (port binding + header-stripping docs; compose comment only) |
| 2.4 unused SESSION_SECRET, cookie flags, throttling, purge, verifyPassword | Steps 19, 20, 21, 22; docs Steps 67, 68 |
| 2.5 image pipeline hardening | Steps 23 (exactly-one target), 24 (decode 400), 25 (https-only ext URL), 26–28 (DB check/rebuild), 29 (trip delete files). Per-parent upload quota/count **skipped** (residual risk). |
| 2.6 CSP hardening / SRI / Polyline | Step 31 (directives); Polyline script + dead `drawRoute` removed in Step 59. SRI/vendoring Leaflet **skipped** (needs vendored assets; residual risk). `img-src https:` kept because external images are an intended feature (now https-only). |
| 3.1 hidden POI names leak | Decision applied: Step 7 (full data to client, UI-only hiding), Step 8 (`isPoiWithinUnlockRadius`), Steps 10–12 (every current-leg POI always shows ❓/⭐, tap in range = discovery, locked card out of range, no name before discovery, works offline), Step 11 (remove name toast), Step 13 (photo/escaping), docs Steps 66/70. |
| 3.2 unsafe innerHTML in child UI | Steps 13 (location card + test), 14 (dashboard) |
| 3.3 degree-box unlock radius | Steps 8, 12 (radius check moved into the location card; marker visibility is distance-independent per the revised Step 10) |
| 4.1 marker discoveries never synced | Steps 10, 11 (marker click calls passed `onDiscover` → `runSync.sendDiscovery`) |
| 4.2 live-run progress 0–1% | Step 32 |
| 4.3 live-run duplicate listeners | Step 33 |
| 4.4 route geometry one leg/no status filter; lat/lng range | Steps 36, 37 |
| 4.5 run mutation validation gaps | Steps 38, 39 (+ tests) |
| 4.6 dead reckoning fake GPS / no cap / auto Demo | Steps 41 (estimate flag, 300 s cap, recent speed, no state sync/reroute), 42 ("Waiting for GPS", manual-only Demo), 8 (never unlock from estimates), docs Steps 67/70 |
| 4.7 more than one active run | Step 40 (end all active runs; test); docs Step 70 |
| 4.8 offline/service-worker gaps | Step 2 (APP_SHELL), 47–48 (clear IndexedDB + cached images on logout), 49 (network-first images, redirect/put guards), 50 (`no-cache` for `/service-worker.js`). |

| 4.9 trip editor `sort_order: null` | Step 45 |
| 4.9 time-ref editor duplicate listener | Step 46 |
| 4.9 live-run stop leg ordering | Step 34 |
| 4.9 live-run add form: no leg selector / no picker | Steps 35 (leg selector), 55 (address search + Pick on Map) |
| 4.9 malformed stored hash throws | Step 19 |
| 4.9 "Reset Trip" misleading `localStorage.clear()` | Step 15 (button removed) |
| 4.9 `isStop = poi.type !== undefined` | Steps 9, 12 |
| 4.9 `drawLegMarkers` undeclared vars, unused `drawRoute`/`drawLegRoute`/`getLegPoints` | Step 59 |
| 4.9 dead/legacy code, debug `console.log`, `poi-kings-island` block | Steps 60, 61 |
| 4.9 `renderNoActiveRun` parent button unreachable | Step 44 |
| 4.9 `crypto.randomUUID` in insecure contexts | Step 43 (+ test) |
| 4.9 Nominatim User-Agent has no contact | Steps 58, 67 (configurable `GEOCODE_USER_AGENT` + docs) |
| 4.9 `client_mutation_id` pre-check | **No change needed** — verified working (400 not 500). |
| 5.1 SESSION_SECRET/doc claims | Steps 22, 67, 68 (sessions are opaque DB tokens; signing claim removed) |
| 5.2 architecture §26 vs spec-api vs code | Decision: single-family; Steps 66, 62, 68 |
| 5.3 images "exactly one" vs schema | Steps 23, 26, 28, 68, 69 |
| 5.4 spec-api gaps (theme, geocode, 502/503, config) | Steps 67, 68 |
| 5.5 Jest leftovers / spec-db "tests # Jest" | Steps 61, 69 |
| 5.6 README structure / spec-db migrations | Steps 67, 69 |
| 5.7 build-plan checkboxes / Phase 12 stale | Step 70 (status note + updated expectations; boxes left unticked pending field verification) |
| 5.8 Demo Mode over plain HTTP / randomUUID | Step 43; Step 67 notes |
| 5.9 OSM tile usage policy | Decision: keep tiles. Steps 56 (configurable `TILE_URL` via `/api/config`), 57 (client canonical `tile.openstreetmap.org` URL + attribution), 67 (compliance docs), 70 (architecture note). Caching relies on browser HTTP cache (no tile precache/offline download — policy compliant). |
| 5.10 `run_pois.status` `revealed` unused | Step 30 (migration removes it), Step 69 (spec) |
| Known bug 1 refresh | Step 5 diagnosis; Step 6 `beforeunload` guard for dirty metadata. Top-level editor already survives refresh (confirmed hash routing). |
| Known bug 2 address suggestions | Steps 51–55 (Photon server endpoint + client controller/tests + map picker + live-run add form) |
| Known bug 3 stop/POI form UX | Steps 63, 64, 65 |
| Known bug 4 images won't upload | Step 3 (root cause); URL path see 1.2 row |
| §7 `run_route_refresh` stub ignores callerId | Step 16 (real `computeRoute` covered in `route_service.test.js`) |
| §7 missing `});` in sync_service / trip_routes tests | Step 62 |
| §7 trip-list test never asserts scoping | Step 62 (renamed + child read assertion, single-family contract) |
| §7 image test never sends JSON ext_url / no `apiUpload` test | Steps 3 (`apiUpload` test), 23 (JSON ext_url + target tests) |
| §7 run_state_repository happy-path only | Steps 38, 39 |
| §7 db.test.js zero-target rows untested | Steps 28, 30 |
| §7 legacy root tests broken | Step 61 (deleted) |
| §7 `app_bootstrap` hash routing untested | Step 5 (manual diagnosis); no automated DOM test added (residual gap) |
| §7 parent UI modules untested | Manual checks in Steps 32–35, 45–46, 54–55, 63–65 (residual gap) |
| §9 Q1 refresh | Step 5 |
| §9 Q2 image URL error | Step 4 |
| §9 Q3 family/ownership model | Decision: single-family → Step 66 |
| §9 Q4 hidden POI names | Decision: UI-only hiding → Steps 7–13 |
| §9 Q5 dead reckoning / Demo fallback | Decision → Steps 8, 41, 42 |
| §9 Q6 proxy mode | Decision: keep optional, local default → Steps 17, 18, 67 |

































