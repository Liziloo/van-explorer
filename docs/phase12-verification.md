# Phase 12 — Dry-Run Verification Checklist

Step-by-step field verification for **Phase 12 — Real-World Testing**
(`docs/build-plan.md`, Phase 12: Parent / Child / Van / Unplanned itinerary).
This turns the Phase 12 checkboxes into seven runnable dry-run scenarios.
It does not change any product behavior; tick boxes and record evidence.

## How to use this document

- Run scenarios **in order** (1 → 7) on one trip/run where possible, so state
  built in an earlier scenario (started run, recorded choice, cached route)
  is the setup for the next.
- **Pass = every "Expected" bullet holds.** Anything else is a finding: note
  it under the scenario, attach evidence, do not tick the matching Phase 12
  checkbox as done.
- Record wall-clock times for every fault injection (GPS loss, outage,
  diversion). Most pass criteria are timing-based.
- Safety: a passenger performs all GUI/network steps. The driver never
  operates a device while moving. Use a familiar, low-traffic loop for
  scenarios 3 and 5; never divert somewhere unknown just to test rerouting.

## Prerequisites (do once, before Scenario 1)

- [ ] Server built/running (`npm run build`, then `npm start` /
      `npm run dev:server`); `GET /api/health` returns `status: "ok"`.
- [ ] Production service worker in effect (app shell cached; navigations and
      app shell assets `/src/`, `/shared/`, `/styles/` are network-first with
      cache fallback). Hard-refresh once after deploying.
- [ ] A **parent** account and a **child** account exist. Parent-only actions
      are enforced server-side — the child session must never perform them.
- [ ] Test trip fixture containing at minimum:
  - [ ] ≥ 2 legs, ≥ 3 stops (mid-run add/skip needs somewhere to go)
  - [ ] ≥ 1 POI with image, `unlock_radius_m` set (default 500 m)
  - [ ] ≥ 1 stop with a choice group + ≥ 2 choices
  - [ ] ≥ 1 stop/POI image (upload → WebP: web ≤1200 px, thumb ≤300 px)
  - [ ] ≥ 1 time reference (kid-friendly travel-time comparison)
- [ ] `GOOGLE_ROUTES_API_KEY` set **server-side only** (never in client files
      or `/api/config`); routing has succeeded ≥ once so the run has a stored
      route (`route_ver ≥ 1`, `frozen: false`). Scenario 6 depends on this.
- [ ] Parent session (Parent Manager) + child session (Child View), plus
      DevTools on the child device if available (Network tab; Application →
      IndexedDB `van_explorer_v2`).
- [ ] Baseline evidence: current `route_ver`, route screenshot, mobile-data
      counter reset (Scenario 7), trip/run IDs.

### Known behaviors to watch (record what you see; not automatic failures)

1. **Dead-reckoning is capped at 300 s.** Both the reusable driver in
   `src/services/location_service.js` (`maxDurationMs`) and the child
   view's own dead reckoning in `src/main.js` cap estimation at 300 s.
   Afterwards the child view shows "Waiting for GPS", and Demo Mode is
   manual only (never entered automatically on GPS loss).
2. **Only child run-sync mutations queue offline.** Discoveries, choice
   selections, and runtime-state PATCHes go through the IndexedDB outbox.
   Parent Manager edits made *while offline* (e.g. a mid-run stop add) are
   sent directly and fail — they are **not** queued. Never mark Scenario 1's
   mid-run edit "synced later" if attempted offline.
3. **`/api/*` JSON is network-only** in the service worker (shell and
   `GET /api/images/*` binaries are cache-first). Offline, the child view
   falls back to the IndexedDB `active_run_cache` copy from the last
   successful fetch and shows the offline banner.
## Scenario 1 — Parent GUI authoring + mid-run stop edit

_Covers Phase 12 Parent: "Create a trip through GUI", "Edit a trip through
GUI", "Change an active trip". Endpoints: `POST/PATCH /api/trips`, nested
leg/stop/POI/choice CRUD, `POST /api/trips/:id/runs`,
`PATCH /api/runs/:id` (mid-run `stops: [{action}]`)._

### Setup
- [ ] Signed in as **parent**; child device logged in as **child**.

### Steps
1. Parent Manager → **Create New Trip** (name, description, sort order) →
   Create Trip. (Blank name and non-integer sort order must be rejected
   inline client-side, with no request sent.)
2. Open the trip in the editor; add **via GUI only** (no JSON editing):
   a leg, a stop on it, a POI on the leg, a choice group with two choices on
   a stop, one image, one time reference.
3. Save each piece; refresh the tab; reopen the trip.
4. **Start Trip Run** (confirm) → opens the live run panel. Note run ID and
   that starting snapshot-copied the definition into run state.
5. Live run panel → **Add Unplanned Stop** (name, lat, lng, stop type) →
   Add Stop, on the current leg.
6. **Skip** a later planned stop from the live run panel.
7. Child device: wait for the next poll (≤45 s, tab **visible** — polling is
   visibility-gated) and observe map/stop list.
8. Negative checks as **child**: no GUI path to create/edit a trip or the live
   run; if calling the API directly, child `POST /api/trips`,
   `POST /api/trips/:id/runs`, `PATCH /api/runs/:id` must be 403 server-side,
   not merely hidden UI.

### Expected
- [ ] All fixture content created/saved **only through the GUI**.
- [ ] After refresh, the trip reopens with every item exactly as saved;
      invalid input shows an inline error and persists nothing.
- [ ] Run starts once; a second start does not leave two confusing active runs
      (record actual behavior).
- [ ] Mid-run add: stop appears in live run panel **and** on child map after
      the next poll, as run-only state (definition FK NULL); reopening the
      saved trip editor shows the definition unchanged (no leak).
- [ ] Mid-run skip: stop shows skipped on both devices; child progress no
      longer targets it.
- [ ] Child cannot perform any parent mutation (UI absent **and** API 403).

### Evidence
- [ ] Screenshots: trip list, editor (all content), live panel before/after
      add+skip, child map with added stop. Note any unclear validation text.

## Scenario 2 — Child discovery/choice + refresh recovery

_Covers Phase 12 Child: "Explore POIs", "View imagery", "View stop
information", "Make choices", "See choice state", "Experience discovery
feedback", "Read travel-time display"; Parent: "View child choice",
"Respond to child choice", "Recover state after refresh". Endpoints:
`POST /api/runs/:id/discoveries`, `POST .../choice-groups/:groupId/select`
(auth), `POST .../respond` (parent). Kid mutations carry
`client_mutation_id` and are idempotent on resend._

### Setup
- [ ] Active run from Scenario 1; child device travelling the route toward
      the fixture POI and the choice-group stop; parent live panel open.

### Steps
1. Approach the POI: a generic marker with no name or details appears only
   within `unlock_radius_m` (default 500 m); tapping it performs discovery
   and reveals the name/details (works offline). Confirm **no toast or
   label shows the name before discovery** (the UI hides the hidden POI
   details; the server returns full POI data which the UI hides).
2. Tap the marker to complete the discovery (marker turns ⭐); open the
   imagery; watch discovery feedback.
3. At a stop/leg, record the travel-time display (raw + kid-friendly units,
   e.g. "57 minutes ≈ 2 Bluey episodes", from configured time references).
4. At the choice stop, select a choice as the child.
5. Parent live panel: confirm status `selected` + picked label; send response.
6. Child device: confirm response appears; status becomes `responded`.
7. **Refresh recovery:** hard-refresh the child tab; then fully interrupt
   (switch away / lock-unlock / reopen the app). Re-check run, discovery,
   choice, response, progress.
8. Resend the same discovery/choice if the UI allows (or replay from
   DevTools) with the **same** `client_mutation_id`.

### Expected
- [ ] Generic marker (no name/details) appears only within `unlock_radius_m`
      (⭐ after discovery); tapping it performs discovery and reveals
      name/details (works offline); no toast or label shows the name before
      discovery; the server returns full POI data which the UI hides.
- [ ] Name/trivia/description visible **only after** discovery.
- [ ] Travel-time shows raw duration **and** kid-friendly comparison.
- [ ] Choice persists server-side: parent sees `selected` + label unprompted;
      parent response reaches child; status `responded`.
- [ ] After refresh **and** full reopen: run, discovery, choice, response,
      progress all recovered — nothing reset or duplicated.
- [ ] Resend with same `client_mutation_id` returns the existing record.
- [ ] Child cannot respond to its own choice (UI: no form; API: 403).

### Evidence
- [ ] Screenshots: POI before/after, choice on child+parent, parent response
      on child, post-refresh child view. Note measured unlock point vs radius.
## Scenario 3 — 5-minute GPS drop → dead reckoning → recovery

_Covers Phase 12 Van: "Test GPS accuracy", "Test lower-accuracy location
source", "Test dead reckoning", "Test temporary GPS loss". Mechanism
(`src/main.js`): transient errors (code 2/3) start dead reckoning if a speed
estimate exists (EMA α=0.3), advancing the marker along route geometry every
2 s via the **same** `handleLocationUpdate` path as real fixes; code 1
(permission) shows the GPS error overlay instead. Fixes: accuracy ≤10,000 m
accepted (coarse sources OK), stale fixes >120 s dropped._

### Setup
- [ ] Real GPS flowing (note accuracy), route loaded, van moving steadily
      (speed estimate established — dead reckoning requires it; without one
      the app falls back to mock tracking, which is a finding).
- [ ] Safe, straight-ish stretch where 5 min of travel stays on-route.
      Timer ready; screenshot marker/progress at T0.

### Steps
1. T0: note last GPS timestamp, accuracy, speed, marker position, progress %.
2. **Inject the drop** (record method + clock time). Preferred, in order:
   (a) real tunnel/underpass/car-park; (b) airplane mode **with
   Wi-Fi/location also off** if that truly kills fixes — verify fixes stop
   (airplane mode alone may still yield a cached fix; >120 s stale fixes are
   dropped); (c) DevTools geolocation override — *desktop/dev only, not a
   field pass*.
3. Observe the full **5 minutes**: marker advancing along route at ~pre-drop
   speed? Progress/remaining updating? Any overlay, freeze, or jump to mock?
   Note drift each minute. (Both the reusable driver and the child view cap
   dead reckoning at 300 s; after that "Waiting for GPS" is shown and Demo
   Mode is manual only.)
4. During the outage, exercise unrelated functions: POI card, stop card,
   already-loaded imagery, travel-time display.
5. **Recover:** exit the outage / re-enable location. Note time to first new
   fix and the transition: marker must snap/reconcile to the real fix
   (estimate discarded — no slow crawl, no blending position).
6. Optional low-accuracy sub-test: repeat briefly on Wi-Fi positioning only
   (accuracy hundreds–thousands of metres); tracking should continue.

### Expected
- [ ] Last known position is kept; marker **advances continuously** along the
      existing route while a recent speed estimate exists, capped at 300 s;
      progress and remaining distance/duration keep updating; no
      reset/disappearance; no error overlay for codes 2/3.
- [ ] Estimated positions are **not** synced as `last_gps_at`/`last_lat`/
      `last_lng` and do **not** unlock discoveries; after the 300 s cap (or
      with no recent speed) "Waiting for GPS" is shown.
- [ ] Dead-reckoned distance plausible vs ground truth each minute (record
      drift; lag/lead OK, frozen/teleporting marker is not).
- [ ] Already-loaded cards/imagery remain usable during the outage.
- [ ] On GPS return: dead reckoning stops, marker reconciles to the real fix,
      progress consistent with real location.
- [ ] Coarse fixes (accuracy ≤10 km) accepted; >120 s stale fixes never
      shown as current.

### Evidence
- [ ] Minute-by-minute screenshots or screen recording; T0/recovery times;
      pre-drop accuracy/speed; drift notes at 1/3/5 min.
## Scenario 4 — 10-min WireGuard/cellular outage → IndexedDB outbox → reconnect sync

_Covers Phase 12 Van: "Test connectivity outage", "Test connectivity
recovery", "Test application refresh", "Test device interruption". Mechanism:
navigations and app shell assets (`/src/`, `/shared/`, `/styles/`) network-first
with cache fallback (service worker); `/api/*` JSON network-only; child view
falls back to IndexedDB `active_run_cache` + offline banner
(`src/services/run_adapter.js`); kid mutations (discovery, choice select,
runtime-state PATCH) enqueue into IndexedDB `mutation_outbox` on network/5xx
failure and replay **FIFO** on reconnect (window `online` event or next
successful 45 s poll), dropped permanently on 4xx, backoff 1 s→30 s on
retryable failures. The van reaches the homelab over WireGuard (Archer A7)
backed by phone cellular (architecture §3/§19) — kill **both** paths._

### Setup
- [ ] Run loaded on child device while online (`active_run_cache` populated);
      note `route_ver`. Parent device online as canary.
- [ ] DevTools available on child device (a desktop dry-run may substitute;
      record which was done): Application → IndexedDB `van_explorer_v2`.

### Steps
1. Baseline online: record one discovery or choice; confirm it lands
   server-side immediately (parent sees it) and `mutation_outbox` is empty.
2. **Kill connectivity both ways** (hotspot off / WireGuard down / airplane
   mode). Record T0. Confirm what the child view shows (cached trip? banner?).
3. During the outage on the child device: (a) record a discovery,
   (b) make a choice selection, (c) keep driving so runtime-state PATCHes are
   attempted (throttled 25 s; immediate on leg/stop change). After each,
   inspect `mutation_outbox` (count, order, `client_mutation_id`s).
4. **Refresh the child tab mid-outage**, then reopen the app: cached run must
   reload offline; the queued mutations must survive.
5. From an offline parent device, attempt one mid-run edit — expect a visible
   failure (parent edits are **not** queued; Watch item 2). Never count this
   as synced-later work.
6. **Restore connectivity** (hotspot/WireGuard/cellular). Record time-to-sync;
   watch the outbox drain and the parent panel update.
7. Idempotency spot-check: replay one item manually if possible — same
   `client_mutation_id` must return the existing record, no duplicate rows.

### Expected
- [ ] During outage: shell + previously loaded trip/route/POIs/stops/imagery
      display; offline banner shown; no crash, no blank map.
- [ ] Each offline kid mutation is **queued** in `mutation_outbox` in the
      order performed; refresh/reopen does not lose the queue.
- [ ] On reconnect (≤ one 45 s poll cycle, typically sooner via `online`
      event): outbox drains **FIFO**; parent observes items in original
      order; queue empties; banner clears; polling resumes.
- [ ] No duplicates after replay (idempotent by `client_mutation_id`).
- [ ] A server-rejected (4xx) queued item is dropped permanently and does not
      block later items (record if observed; unit tests cover it otherwise).
- [ ] Offline parent edit fails **visibly** and is not silently queued.

### Evidence
- [ ] Outbox screenshots mid-outage (count/order), offline banner, parent
      panel after sync; T0 / restore / drain-complete times; leftovers = none.
## Scenario 5 — Brief gas stop (no reroute) vs sustained diversion (one reroute)

_Covers Phase 12 Van: "Test route deviation"; Unplanned: "Test minor
excursion without route replacement", "Test substantial route change".
Mechanism: client deviation detector (`src/services/deviation_detector.js`)
triggers only after staying **>1000 m** off-route for **≥120 s** while moving
**≥3 m/s**; on-route or slow/stopped resets the timer. Trigger →
`POST /api/runs/:id/route`, additionally gated by a **5-min server cooldown**:
inside the window the stored route is served unchanged (`frozen: true`, same
`route_ver`, provider not called); only a parent `force: true` bypasses it
(child force → 403). Child-triggered route refresh is allowed: `POST
/api/runs/:id/route` returns 200 for the child session._

### Setup
- [ ] Active run with stored route (`route_ver` + last-compute time noted).
- [ ] On your loop: a stop >1 km off-route, and a parallel-road diversion
      (moving, rejoins route or same next stop) — pre-plan both; no unknown
      roads. Timer + second person watching `route_ver` (Network tab/log).

### Part A — Brief gas stop (must NOT reroute)
1. Record `route_ver`, route screenshot, cooldown start (last compute).
2. Drive to the off-route stop (>1 km); stop fully (speed <3 m/s); stay well
   past 120 s (≥10 min if schedule allows).
3. Watch for any reroute request (Network tab), redraw, or `route_ver` change.
4. Return to the route; confirm tracking resumes on the **original** route.

### Part B — Sustained diversion (must reroute exactly once)
1. Start only **after** the 5-min cooldown from the last successful compute
   expires (earlier, a correct trigger is still served frozen — that is the
   cooldown working, not a failure).
2. Take the diversion: >1 km off-route, moving ≥3 m/s (≈11 km/h) continuously.
   At ~60 s: still no reroute expected. At **≥120 s** sustained: exactly one
   reroute request.
3. Confirm new geometry, remaining distance/duration updated to the diversion,
   and `route_ver` incremented **by exactly 1**.
4. Stay diverted ≥5 more min: **no second reroute**. Repeated triggers inside
   the window return the stored route `frozen: true` (detector stays
   triggered vs the old route — it must not spam recomputes).
5. Rejoin the (new) route; tracking resumes. Optional API check (passenger):
   parent `force: true` inside cooldown → allowed, +1; child force → 403.

### Expected
- [ ] **A:** zero reroute requests while stopped off-route at any duration;
      `route_ver`/geometry unchanged; resume on original route.
- [ ] **B <120 s:** no reroute even moving >1 km off-route (blips/short
      excursions never trigger; timer resets on return/stop).
- [ ] **B ≥120 s moving:** exactly one effective reroute, `route_ver` +1,
      geometry + remaining distance/duration reflect the diversion.
- [ ] **Cooldown:** triggers within 5 min of that compute → stored route,
      `frozen: true`, same `route_ver`, no provider calls; after the window a
      further sustained deviation may reroute again (+1).
- [ ] Parent force bypasses cooldown (+1); child force is 403.

### Evidence
- [ ] Timeline (off-route entry, stop/depart, trigger), `route_ver`
      before/during/after, Network-tab route POSTs, route screenshots.
## Scenario 6 — Google API failure freeze

_Covers Phase 12 Van: "Test routing outage", "Test route refresh". Mechanism
(`server/routes/run_routes.js`, `server/services/route_service.js`): routing
is server-side only (key never in client); results cached in `route_cache`
(quantized origin+stops, ~11 m); 5-min cooldown as in Scenario 5. On provider
failure (non-OK/network → 502; key missing → 503): if a stored route exists it
is preserved **untouched** and served `frozen: true` (same geometry/`route_ver`);
with **no** stored route the request fails 503 `routing_unavailable` — never an
empty route. Child-triggered route refresh is allowed: `POST
/api/runs/:id/route` returns 200 for the child session._

### Setup
- [ ] Run with a stored route; record `route_ver`, geometry hash, remaining
      distance/duration. A refresh triggerable **after** cooldown expiry (or
      parent `force: true`) — an in-cooldown refresh never reaches the
      provider and proves nothing.
- [ ] Passenger can restart the server with a bogus/absent
      `GOOGLE_ROUTES_API_KEY`, or block `routes.googleapis.com` egress.

### Steps
1. Baseline: successful refresh (post-cooldown or parent force); record new
   `route_ver` + geometry — this is the route that must freeze.
2. **Break Google:** restart server with an invalid key (clean 502 path),
   *or* unset the key (clean 503 path), *or* block egress. Record method+time.
   Confirm the app/server stays up (`/api/health` ok, child view loads).
3. Trigger refresh: parent `force: true` first; then again via sustained
   deviation if Scenario 5 Part B is handy.
4. Inspect response + UI: `frozen: true`? Geometry/`route_ver` identical to
   baseline? Child map still tracking/progressing on the frozen route (freeze
   affects routing, not GPS tracking)?
5. Repeat triggers over ~2 min: no route loss, no crash loop, no download
   storm (cross-check Scenario 7 counters).
6. **Restore** valid key/egress; trigger one more refresh.
7. Fresh-run sub-case (only if a second run is cheap): with Google still
   broken, start a **new** run (no stored route); attempt its first route
   fetch; record status + UI. Restore Google; confirm the run then routes
   normally. Always end with Google restored.

### Expected
- [ ] Stored route present: every failed refresh returns **identical**
      geometry + `route_ver` with `frozen: true`; DB route untouched.
- [ ] Child view keeps displaying/tracking on the frozen route; progress,
      POIs, stops, choices unaffected throughout the outage.
- [ ] Key-absent variant: internal 503 but same frozen-route client response
      (no blank/empty route).
- [ ] No-prior-route sub-case: explicit 503, no fake geometry; after restore
      the run routes and `route_ver` starts incrementing.
- [ ] After restoration: next successful refresh replaces the frozen route
      (`frozen: false`, `route_ver` +1; remaining distance/duration updated).
- [ ] No Google URL/key in client files, page source, or `/api/config` at any point.

### Evidence
- [ ] `route_ver`/geometry before, during (×2), after; response snippets
      (`frozen`, status); child-tracking screenshots; `grep` shows no
      `googleapis` under `src/` (server-only).
## Scenario 7 — Rear-seat mobile bandwidth check

_Covers Phase 12 Van: "Test bandwidth behavior", "Test screen readability
from rear seats". Architecture §19: the van's Internet rides phone cellular
data, so child devices must not consume large bandwidth. Design targets:
infrequent route requests (5-min cooldown + route_cache), state PATCHes
throttled to 25 s, run polling every 45 s while visible, cached shell/assets
reused, images served resized (web ≤1200 px WebP / thumb ≤300 px WebP,
`server/services/image_service.js`) and cache-first via the service worker;
`/api/*` JSON is network-only (small, but fetched live). Leaflet tiles are
the wildcard — the app shell caches CDN scripts/styles, **not map tiles**,
so tile volume depends on pan/zoom behavior._

### Setup
- [ ] Phone (data source) counters readable: per-device stats (Android
      Settings → Data usage; iOS Settings → Cellular) or router (Archer A7)
      client stats. Note hotspot device list — only the test devices on it.
- [ ] Child device: DevTools Network tab available for the desktop dry-run
      leg (record MB by type); in-van leg uses device/router counters.
- [ ] Rear-seat position marked; device brightness that a child would use.

### Steps
1. **Reset and baseline (cold):** reset counters; clear the service-worker
   cache + site data on the child device (fresh-install simulation). Load the
   app once, sign in, open the active run, pan/zoom the map for 1 minute as a
   child realistically would. Record total MB (cold load will be the worst case).
2. **Steady-state cruise (the number that matters):** reset counters; drive
   normally for **30 min** with the child view open and visible, no deliberate
   pan/zoom, no imagery browsing beyond one POI/stop card. Record MB/hour.
   In Network tab (if present), tally: `route` POSTs (expect ≤ ~1 per 5 min
   of *triggered* refresh, normally far fewer), state PATCH cadence (~25 s
   ceiling), `runs/active` polls (~45 s), image fetches.
3. **Refresh test:** hard-refresh the child tab 3× in a row. Each refresh must
   re-fetch small JSON only — shell/JS/CSS/images from cache (Network tab:
   sizes ~0 / `(memory cache)` / service-worker served). Record MB per refresh.
4. **Imagery pass:** open every fixture stop/POI image once (web variant),
   then again. First pass downloads ≤1200 px WebPs; second pass must be
   cache-served (~0 network). Note largest single image payload.
5. **Offline reuse:** online-load the run once, then airplane-mode the child
   device and reopen: shell + previously viewed images display with zero
   cellular use (cross-check Scenario 4).
6. **Rear-seat readability (same session):** from the actual rear-seat
   position, at arm's length, in daylight and shade: can the child read
   (a) remaining time + kid-friendly comparison, (b) next stop name,
   (c) current city/county/state location card, (d) POI/discovery prompts,
   (e) choice buttons? Tap targets usable without looking away from road?
   Repeat briefly with screen brightness at child-typical level, not max.

### Expected
- [ ] Steady-state cruise is **small**: record MB/hour; flag anything trending
      toward continuous download (no fixed budget is set in the build plan —
      judge against "normal travel must not generate excessive mobile-data
      usage", Phase 10; a good dry-run result is well under ~10 MB/hour with
      tiles idle, and the route/state/poll cadences above are the *only*
      recurring traffic).
- [ ] No full-trip re-downloads on refresh (Step 3): refreshes cost KBs of
      JSON, not MBs of assets; trip data is not bundled as static JSON.
- [ ] Repeat image views are cache-served; no original-size uploads are ever
      served to the child device (web ≤1200 px / thumb ≤300 px WebP only).
- [ ] Route requests are infrequent (cooldown + cache); no per-fix/per-second
      network chatter — GPS processing is local; only 25 s-throttled PATCHes
      and 45 s polls leave the device.
- [ ] **Readability:** all five items in Step 6 legible/usable from the rear
      seat at child brightness, day and shade (note failures per item —
      text size/contrast is a Phase 12 finding, not a scenario abort).

### Evidence
- [ ] Counter readings: cold load MB, 30-min cruise MB (→ MB/hour), per-refresh
      MB, largest image payload; Network-tab tallies if available.
- [ ] Readability verdicts per item (a–e), lighting/brightness conditions.

## Scenario 8 — Shared GPS (parent beacon / OwnTracks) (U-006)

_Optional add-on check for the shared GPS source (`docs/plan-u-006-shared-gps.md`).
Covers `GET/PATCH /api/settings/gps-source`, `POST /api/settings/gps-source/rotate-token`,
`GET /api/runs/active/position`, `POST /api/hooks/owntracks/:token`._

### Setup
- [ ] Parent + child accounts, an active run, and a GPS-capable parent phone plus a
      GPS-less tablet (location denied).
- [ ] Parent live-run panel (`#/parent/run`) shows the **Shared GPS (parent phone)** section.

### Steps & expected
- [ ] Default mode is `device`: child behaviour unchanged; a webhook location updates
      `trip_runs.last_lat/lng` but followers do not move while mode is `device`.
- [ ] Parent switches to **Shared GPS**: persisted across reload; URL displayed; **Copy**
      works; **Rotate token** changes the URL and the old URL returns `401`; child login
      gets `403` on the settings API.
- [ ] **Phase A (beacon):** with a parent's Child View open on a GPS phone, the tablet
      follows within ~5 s (dashboard, POI proximity, arrival auto-open), no waiting bar.
- [ ] **Phase B (OwnTracks):** with OwnTracks HTTP mode pointed at the webhook URL, the run
      updates when the phone publishes (including with the parent app closed); the tablet
      follows within ~5 s.
- [ ] Stop the shared source: after the fix ages past 120 s the tablet dead-reckons, then
      shows **Waiting for shared GPS…** (no stale marker left on screen). Demo Mode still
      overrides shared following until reload.
- [ ] Security/edge cases: bad token → `401`; non-location / stale `tst` / `acc > 10000` /
      no active run → `200 []` with no position rollback; malformed JSON → `400`.

## Phase 12 coverage map (for ticking build-plan.md)

| Scenario | Phase 12 checkboxes addressed |
|---|---|
| 1. Parent authoring + mid-run edit | Parent: create/edit trip via GUI, change active trip |
| 2. Discovery/choice + refresh | Child: map, POIs, imagery, stops, choices, choice state, discovery, travel time · Parent: view/respond choice, refresh recovery |
| 3. GPS drop → dead reckoning | Van: GPS accuracy, low-accuracy source, dead reckoning, temporary GPS loss |
| 4. Outage → outbox → sync | Van: connectivity outage/recovery, app refresh, device interruption |
| 5. Gas stop vs diversion | Van: route deviation/refresh · Unplanned: minor excursion, substantial change |
| 6. Google failure freeze | Van: routing outage, route refresh |
| 7. Bandwidth + readability | Van: bandwidth behavior, rear-seat readability |
| 8. Shared GPS (U-006, optional) | Van: shared GPS source / GPS-less tablet support (see plan-u-006) |

_Left for a real (non-dry-run) drive: "unexpected delay", "unplanned
overnight stop", "changed destination" (Unplanned) — rehearse the GUI/policy
paths via Scenario 1's mid-run add/skip and record the gaps; tick those boxes
only after they happen on a real trip._

## Sign-off

- [ ] All 7 scenarios run (or explicitly deferred with a reason per scenario).
- [ ] Every failure/sh deviation logged above with evidence; no Phase 12 box
      ticked on a failed scenario.
- [ ] Google key / WireGuard / cellular restored; test run ended or paused
      cleanly; counters/screenshots attached.
- [ ] Milestone 12 ("survives realistic use") judged: ____ (pass / pass with
      findings / fail) — tester: ____________ date: ____________
