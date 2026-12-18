# Van Explorer — Upgrade Backlog

Tracking document for planned upgrades and improvements that are **not** part of the
current build. Each entry records the problem, the current behaviour (with code
references), the proposed scope, open decisions, and how to verify when done.

## How to use this doc

- One section per item, numbered `U-001`, `U-002`, … Never reuse a number.
- Status values: `idea` · `planned` · `in progress` · `done` · `parked` · `rejected`.
- Keep "Current behaviour" factual and cite file paths/line numbers so the next person
  can re-verify before starting.
- When an item is implemented: update the status, add a short "Outcome" note, and update
  the affected specs (`docs/spec-db.md`, `docs/spec-api.md`, `docs/architecture.md`,
  `README.md`) in the same change.
- Tests: `npm test` (see `package.json`); server tests live in `tests/server/`.

## Index

| ID | Title | Status | Priority |
| --- | --- | --- | --- |
| U-001 | Per-user discovery and choice state | idea | high |
| U-002 | iPad / Kindle / mobile compatibility and parent setup guide | in progress (Scope A done) | high |
| U-003 | Parent trip preview map | idea | medium |
| — | _Parked ideas_ (unscoped, see end of doc) | idea | — |

---

## U-001 — Per-user discovery and choice state

**Status:** idea · **Priority:** high · **Area:** server (DB + API), client (child view)

### Problem

All POI discoveries and choice selections are stored once per **run**, not per **user**.
When two children ride in the van and each opens the trip on their own device, the first
child to tap a mystery spot marks it discovered for everyone; the second child never sees
the ❓ marker or gets to make the discovery themselves. Likewise a choice selected on one
device shows as selected on every device.

### Current behaviour (as of this writing)

- `run_discoveries` has `UNIQUE (run_id, poi_id)` (`server/db/migrations/0002_runs.sql:107`;
  `user_id` made nullable in `0006_run_discoveries_user_set_null.sql`). `user_id` is
  recorded but not used to scope reads or writes.
- `recordDiscovery()` returns the existing row when `(run_id, poi_id)` already exists
  (`server/repositories/run_state_repository.js:191-223`) and then sets
  `run_pois.status = 'discovered'` globally (`:227-229`).
- `getActiveRunHydrated()` returns every `run_discoveries` row for the run plus every
  `run_pois` row; `run_adapter.js` derives `discoveredIds` from **both** `run.pois[].status`
  and `run.discoveries` (`src/services/run_adapter.js:166-168`).
- `run_choice_states` is keyed by `group_id UNIQUE` (one row per group per run);
  `selectChoice()` overwrites that single row with the latest selector's `user_id`
  (`server/services/choice_service.js:28-65`).
- Client: `src/main.js` `handlePoiDiscovery()` / `onSelectChoice()` POST to the run-level
  endpoints and write `van_explorer_discoveries` to `localStorage` (write-only today;
  nothing reads it back). `run_adapter.js` offline fallback patches pending mutations into
  the cached run (`src/services/run_adapter.js:88-115`).
- `map_service.js` and `location_card.js` receive one `discoveredIds` Set and one
  `userChoices` map for the whole session.

### Desired behaviour

- Each authenticated user (including each child account) has their **own** set of
  discovered POIs and their own choice selections for the active run.
- One child's discovery does not change what another child sees: their ❓ marker stays
  until that child's own device unlocks it; each device's map/dashboard/ribbon reflects
  only its user's discoveries and choices.
- Parents can still see per-user progress (who discovered what) in the live run panel —
  optional but useful for the "which kid found the most" conversation.
- Offline queueing and idempotent replay keep working per user.
- Existing runs are backfilled sensibly (see decisions below).

### Proposed design (to refine before implementation)

1. **Schema (new migration `0007_user_discovery_state.sql`)**
   - `run_discoveries`: replace `UNIQUE (run_id, poi_id)` with
     `UNIQUE (run_id, poi_id, user_id)` (keep `user_id` nullable for deleted users;
     consider a partial index or `COALESCE` note for NULL-owner rows).
   - `run_choice_states`: make the row per `(run_id, group_id, user_id)` instead of
     `group_id UNIQUE`; add the matching unique index. Keep `user_id` nullable for
     proxy/deleted cases or decide to require it.
   - Decide whether `run_pois.status` stays as a **derived/legacy** global flag or is
     dropped from the child payload. Recommend: stop writing it on discovery (or treat
     the per-user `discoveries` list as the single source of truth in the adapter) and
     keep the column for the parent overview only.
2. **API (update `docs/spec-api.md`)**
   - `GET /api/runs/active` (any authenticated user): return `discoveries` and
     `choice_states` filtered to `user_id = req.user.user_id`.
   - `POST /api/runs/:id/discoveries`: idempotency key becomes
     `(run_id, poi_id, user_id)` + `client_mutation_id`; return the caller's row.
   - `POST /api/runs/:id/choice-groups/:groupId/select`: upsert the caller's state row.
   - Optional parent-facing reads: e.g. `GET /api/runs/:id/progress` (parent only)
     returning per-user discovery/choice summaries. Decide whether to add now or later.
   - `POST /api/runs/:id/choice-groups/:groupId/respond` stays parent-only; clarify which
     user's state it responds to (the selected row for that user, or all rows).
3. **Client**
   - `run_adapter.js`: build `discoveredIds`/`userChoices` from the caller-scoped lists
     only; keep the offline pending-mutation patch aligned with the new payload.
   - `main.js`: no change to POST shapes beyond what the server needs; consider storing
     the user id with the `van_explorer_discoveries` cache (or dropping the unused key).
   - `live_run_panel.js`: if the parent overview is added, show per-child progress.
4. **Migration / backfill**
   - Existing `run_discoveries` rows keep their `user_id`; runs that already ended are
     history. For an active run at deploy time, decide whether to (a) leave existing
     rows attributed to their original user only, or (b) expand each discovered POI to
     every child so nobody loses state mid-trip (`(b)` avoids a mid-trip surprise).
   - Back up `./data/app.db` before applying (see `server/scripts/backup_db.sh`).
5. **Tests to add/update**
   - `tests/server/run_state_repository.test.js` — discovery idempotency per user;
     two users discovering the same POI produce two rows; one user's discovery does not
     leak to the other.
   - `tests/server/run_routes.test.js` — `GET /api/runs/active` is scoped to the caller;
     discovery/select as child A vs child B (need a second child fixture).
   - `tests/server/choices.test.js` — per-user choice state and parent respond semantics.
   - Client: `tests/client/run_adapter.test.js` — adapter uses caller-scoped lists.

### Open decisions

- Should the parent live-run panel show per-child progress, or only per-run totals?
- Do siblings share the **map marker** (e.g. ⭐ on a POI already found by a sibling, so
  they know to skip it) or is each child's map fully independent? (Fully independent is
  the default proposal.)
- Should choice responses from a parent apply to one child or all children at once?
- What happens when a child account is deleted mid-run (`user_id` set NULL)? Adopt the
  same "keep history, attribution becomes NULL" rule as migration 0006.

### Verification

- Two devices logged in as different child accounts, same active run: child A taps a
  POI in range → A sees ⭐, B still sees ❓ and can unlock it themselves; both states
  survive a reload; `GET /api/runs/active` differs per caller.
- Offline discovery on one device replays once (idempotent) without duplicating rows.
- Parent live-run view behaviour matches the decided option.
- `npm test` passes; migration applied to a copy of `data/app.db` keeps every run readable.

---

## U-002 — iPad / Kindle / mobile compatibility and parent setup guide

**Status:** in progress · **Priority:** high · **Area:** docs (parent runbook) + optional client hardening

**Progress:** Scope A delivered — [`docs/device-setup.md`](device-setup.md) covers the
before-you-leave checklist, per-device instructions (iPad/Safari, Kindle Fire/Silk,
Android/Chrome), the pre-drive smoke test, on-screen GPS/offline message meanings, and
known limitations; linked from `README.md`. Scope B (code hardening) not started; real-device
field verification still to be recorded.

### Problem

Families are likely to bring a mix of devices — iPads (often Wi-Fi-only, no GPS chip),
Amazon Kindle Fire tablets (Silk browser, no GPS, older Chromium on Fire OS ≤ 7), and
Android phones (Chrome, full support). Today parents have to discover the hard parts by
trial and error:

- Geolocation and the offline service worker require a **trusted HTTPS** origin; a
  self-signed certificate silently breaks GPS/offline on iPad/some Android setups.
- The app discards fixes coarser than **10 000 m** and fixes older than **120 s**
  (`src/services/location_service.js:3-7, 136-143`), so network-only positioning on a
  Kindle Fire or a Wi-Fi iPad on a hotspot can sit at "Waiting for GPS…" indefinitely.
- Demo Mode is a manual button and is **local-only** (never writes discoveries, choices,
  or progress to the server; `src/main.js:42-65, 513-516`).
- The child view uses `replaceChildren()` (`src/main.js:285`), which needs
  Chromium 86+ / Safari 14+; older Fire OS Silk builds may fail to render the child view.
- There is no web app manifest or icon set, so "Add to Home Screen" is a plain
  bookmark and there is no install prompt.

### Scope option A — Parent device setup guide (documentation, recommended first)

Write the runbook parents can follow before a trip. Deliverables:

- A new `docs/device-setup.md` (or a README section) with, per platform:
  - **iPad / iPhone (Safari):** iOS/Safari 14+ minimum; use the `https://` URL; trust the
    certificate (if internal CA: install profile + "Certificate Trust Settings"); enable
    Location Services → Safari Websites → While Using + Precise Location; grant the site
    prompt when the Child View opens; don't use Private Browsing; Wi-Fi-only iPads have
    no GPS — expect coarse fixes and have Demo Mode ready; "Add to Home Screen" for a
    quick launcher.
  - **Kindle Fire (Silk):** no GPS hardware; ensure Fire OS 8 / an up-to-date Silk
    (Chromium 86+); enable Location in Fire OS settings if present; expect
    "Waiting for GPS…" or the permission overlay; Demo Mode is the fallback; certificate
    trust caveat for user-installed CAs; landscape/close extra tabs.
  - **Android (Chrome):** grant precise location; keep the tab foregrounded (polling
    pauses when the tab is hidden — `src/services/run_sync.js:154-157`); screen-awake
    tip; certificate must be trusted.
  - **All devices:** homelab URL reachable from cellular (reverse proxy or
    WireGuard/Tailscale); one online load before leaving so the service worker and
    IndexedDB run cache populate; offline limits (no map tiles cached, `/api` JSON is
    network-only with cached-run fallback); shared run state (one active run, shared
    discoveries until U-001 lands); "Start Trip Run" before handing out devices.
- A short **pre-drive smoke test** checklist (login → allow location → van marker →
  POI tap in/out of range → airplane-mode reload → recover).
- Update `README.md` to link the guide (and fix any statements that conflict with
  `docs/phase12-verification.md`).

### Scope option B — Client/server hardening (code)

Pick from these after (or alongside) the guide:

- `replaceChildren` fallback (`while (el.firstChild) el.removeChild(el.firstChild)`) or
  a shared helper, plus a minimal "browser not supported" message instead of a blank
  screen on old Silk.
- Surface a clearer "location is unavailable/too coarse on this device — use Demo Mode"
  hint on the waiting bar, including the last fix accuracy in dev/debug.
- Make the 10 000 m accuracy gate configurable via `/api/config` (server env) or a
  device-level setting, while keeping the default conservative.
- Add a `manifest.webmanifest` + icons in `index.html`/static so devices get a proper
  home-screen icon/PWA install freshness; update the service worker `APP_SHELL` if new
  static files are precached.
- Optional: allow Demo Mode to optionally write to the server (explicit parent toggle)
  so a tablet without GPS still counts discoveries/choices in the shared run — only
  worth doing if U-001 makes per-user state land.

### Open decisions

- Is the parent guide enough for v2, or is old-Fire-tablet support a hard requirement
  (which would pull in Scope B)?
- Should Demo Mode stay strictly local-only, or be made opt-in syncable for GPS-less
  devices?
- Do we want to recommend one "known good" device class in the guide (e.g. phones and
  cellular iPads for GPS; tablets for viewing) instead of promising full parity?

### Verification

- The guide's smoke-test steps are followed end-to-end on at least one iPad, one Kindle
  Fire, and one Android phone against a real HTTPS homelab deployment, with the results
  noted in `docs/phase12-verification.md` (Scenario 7 device coverage) or a new
  verification section.
- If Scope B items land: old-Silk rendering fallback verified (or documented as
  unsupported), manifest/icons load, and `npm test` passes.

---

## U-003 — Parent trip preview map

**Status:** idea · **Priority:** medium · **Area:** client (parent trip editor)

### Problem

Parents build a trip by filling in text forms across tabs (legs, stops, POIs, time
references) and picking each stop's coordinates in a small modal map. There is no map
overview in the parent workspace, so it is hard to see how the trip is shaping up — stop
order, leg boundaries, legs that zig-zag, a mistyped coordinate, or POIs far off the
route — until a run is started and the Child View is opened on a device.

### Current behaviour (as of this writing)

- `src/parent/trip_editor.js` renders tabbed sections (Trip & Legs, Stops, POIs, Time
  Refs) with no map element; each editor calls `onChanged()` after a save so the editor
  can reload `GET /api/trips/:id`.
- Leaflet is already loaded globally in `index.html:8,61` and tiles/attribution come
  from `getTileConfig()` (`src/services/map_config.js`), so a parent map needs no new
  dependency.
- The only map in the parent UI today is the coordinate-picker modal
  (`src/parent/map_picker.js:16-…`, opened from `stop_editor.js`, `poi_editor.js`, and
  `live_run_panel.js`); it shows one draggable marker, not the trip.
- Trip stops (`stops.lat/lng`, ordered by leg `sort_order` then stop `sort_order`) and
  POIs (`pois.lat/lng`, `pois.leg_id` NULL = all legs) already carry the coordinates
  needed to draw a preview.
- Real driving route geometry is run-scoped only: `POST /api/runs/:id/route` /
  `route_service.computeRoute(runId, legId, …)` requires an active run and caches in
  `route_cache` by run/leg/segment (Google Routes API when `GOOGLE_ROUTES_API_KEY` is
  set). There is no trip-level route/preview endpoint; the child view falls back to
  straight lines between stops when no geometry exists (`src/main.js:306-312`).
- New client modules must be listed in `APP_SHELL` in `service-worker.js` (kept honest by
  `tests/server/service_worker_shell.test.js`).

### Desired behaviour

- The trip editor shows a live map preview of the trip: stops in journey order
  (numbered per leg), connecting lines per leg, and POIs as a distinct marker style.
- The preview updates after every mutation — add/edit/delete stop, add/edit/delete/reorder
  leg, add/edit/delete POI, coordinate change or map-pick — without a page reload.
- Initial view fits the whole trip (and a small "Fit trip" control re-fits after panning).
- Works on a tablet-sized viewport (collapsible or stacked below the editor on narrow
  screens) and obeys the existing CSP/tile configuration (no new map host or key).

### Proposed scope

1. **Phase 1 — straight-line preview (no server change):**
   - New module `src/parent/trip_preview_map.js` exposing a pure
     `buildTripPreviewModel(trip)` (ordered legs → stops + POIs + per-leg polylines;
     handles missing/partial coordinates and empty trips) plus `renderTripPreview(container,
     trip, opts)` / update / destroy using the global `L` and `getTileConfig()` like
     `map_picker.js` does.
   - Mount in `trip_editor.js` as a preview panel (sticky side panel on wide viewports,
     collapsible panel on narrow ones); re-render/re-fit on each `onChanged()` reload.
   - Marker click could highlight/scroll to the matching editor row (nice-to-have).
   - Add the new module to `APP_SHELL` in `service-worker.js`.
2. **Phase 2 — optional real driving-route line (needs a decision):**
   - Either a new trip-scoped preview endpoint (e.g. `POST /api/trips/:id/preview-route`)
     that reuses `route_service`/`route_cache` with trip-scoped cache keys, or keep
     straight lines and only show real geometry during a live run. Consider debouncing,
     Google quota/cost, and behavior with no API key configured.
3. **Tests:**
   - New `tests/client/trip_preview.test.js` for `buildTripPreviewModel` (leg/stop
     ordering, multi-leg boundaries, POIs with and without `leg_id`, empty/invalid
     coordinates, empty trip).
   - Keep `tests/server/service_worker_shell.test.js` green after adding the module.

### Open decisions

- Phase 1 straight lines only, or invest in a trip-scoped real-route preview endpoint
  (Google key/cost, caching, failure fallback)?
- Always-visible side panel vs. a dedicated "Map" tab vs. a collapsible pane?
- Preview only, or also allow editing from the map (click to add a stop at a point, drag
  a stop to move it) in a later iteration?
- Show POIs in the preview (and their names — parents own the trip), and should POIs
  outside the current leg be dimmed?

### Verification

- Add a stop, reorder stops, edit a coordinate, add a leg, add/move a POI → the preview
  reflects the new order/positions each time with no reload, and the busy overlay does
  not break the editor.
- Multi-leg trip preview order matches the child view's leg order and stop sequence.
- Preview fits on load and via "Fit trip"; usable at iPad-width and phone-width
  viewports.
- `npm test` passes (including the service-worker shell test).

---

## Parked ideas (unscoped)

Short list of things noticed while reading the code/review report that are not yet
sized or prioritised. Promote to a numbered `U-xxx` entry when one becomes a real plan.

- Multi-family trip sharing / owner-scoped reads and images (`docs/architecture.md §22`,
  `2026-12-16_AI_Review_Report.md §2.1`).
- Parent-facing per-child progress summary (depends on U-001).
- Dedicated/self-hosted tile provider if OSM tile usage grows (policy risk noted in
  review report §5.9).
- Better offline map experience than "no tiles" (would require a tile caching policy
  change — check OSM tile usage policy first).
