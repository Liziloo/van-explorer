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
| U-004 | Configurable default POI unlock radius | idea | low |
| U-005 | Reusable library for POIs, stops and other trip content | idea | medium |
| U-006 | Shared GPS source via external webhook (OwnTracks) | in progress (code implemented; field verification pending) | high |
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
- Consider a shared GPS source (see **U-006**) so GPS-less tablets follow a parent
  phone's location instead of relying on Demo Mode.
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

## U-004 — Configurable default POI unlock radius

**Status:** idea · **Priority:** low · **Area:** server (settings, validation, importer), client (POI editor, discovery)

### Problem

The default POI unlock radius is hardcoded as **500 m** in the parent POI editor, the
server-side POI validation, and the client discovery fallback, while the V1 importer
creates POIs with **3 000 m** (15 000 m for `major`/`highway_visible`). A family that
wants a different default — e.g. a larger radius for a short driving trip where stops
come up fast, or a smaller one for a walking trip — has to change every POI by hand in
the POI editor. The mismatch also means an imported POI and a manually created POI get
different defaults.

### Current behaviour (as of this writing)

- `src/parent/poi_editor.js:22` — `const DEFAULT_RADIUS = 500;`, used to prefill the
  "Unlock radius (m)" input for new POIs and to display a fallback (`:39, 53`).
- `server/services/trip_validation.js:169` — `validatePoiInput` defaults
  `unlock_radius_m` to `500` when the field is omitted on create (must be a positive
  integer).
- `src/services/discovery_service.js:3, 15-17` — `DEFAULT_UNLOCK_RADIUS_M = 500` fallback
  when a POI/run_poi has no positive-integer radius.
- `server/scripts/import_v1_trip.js:49-50, 67` — importer uses 3 000 m, or 15 000 m for
  major/highway-visible POIs.
- Schema stores the radius per row (`pois.unlock_radius_m`, `run_pois.unlock_radius_m`
  copied at run start); there is already a generic key/value settings table
  `app_settings` (`server/db/migrations/0003_settings.sql`) used by `theme_service.js`
  for keys like `theme`, so no schema change is strictly required for an app-wide
  setting.
- No settings API exists yet apart from the theme routes; `GET /api/config` returns
  env/appVersion/tileUrl only (`server/app.js`).

### Desired behaviour

- The default unlock radius for new POIs is configurable (by a parent) instead of being
  hardcoded, with the current 500 m preserved as the default so existing behaviour does
  not change unless someone edits the setting.
- New POIs created from the parent editor prefill the configured radius; POIs created
  via the API without `unlock_radius_m` get the configured default; the importer's
  default uses the configured value too (keeping its "major" multiplier configurable or
  documented).
- Existing POIs keep their stored `unlock_radius_m` (no silent rewrite), and the child
  discovery logic still honours each POI's stored radius.
- Changing the default is a parent-only action; children cannot change it.

### Proposed scope

1. **Setting storage/API:**
   - Store `poi_default_unlock_radius_m` in `app_settings` (positive integer,
     optionally bounded, e.g. 1–50 000 m; consider a separate key for the importer's
     major-POI radius).
   - Expose the effective value read-only where it is needed (e.g. include it in
     `GET /api/config` or the theme/settings read), and add a parent-only
     `PATCH /api/settings` (or a scoped route) to update it, following the
     `theme_routes.js` validation/error pattern.
2. **Server validation / importer:**
   - Make `validatePoiInput` use the configured default on create (pass it in, or look
     it up once in the route/service layer) while keeping explicit values and partial
     updates unchanged.
   - Update `import_v1_trip.js` to read the configured default (and optionally accept a
     CLI flag for one-off imports).
3. **Client:**
   - `poi_editor.js`: replace the constant with the configured default for the form
     prefill and list display; update parent UI copy to explain it's a default.
   - `discovery_service.js`: keep the configured fallback in sync (or confirm all
     run_pois rows always carry a positive radius so the fallback is only defensive).
   - Optionally add the setting to the Parent Manager (e.g. beside Theme or in a small
     Settings area).
4. **Tests:** update `tests/server/trip_validation.test.js` / POI route tests for the
   configured default; add settings read/write tests (parent allowed, child 403,
   invalid values 400); client tests for `poi_editor` default prefill and
   `discovery_service` fallback.

### Open decisions

- Scope of the setting: app-wide (recommended first), per-trip, or per-category
  (e.g. different default for `roadside_curiosity` vs `major`)?
- Do we keep the importer's 3 000 m / 15 000 m behaviour or align it with the configured
  default?
- Should there be a "apply to existing POIs" bulk action, or only affect newly created
  POIs?
- Bounds/UX for the value (e.g. 1–50 000 m, warn when very large so every marker unlocks
  from far away).

### Verification

- Change the default to a new value in the parent UI → a newly added POI prefills and
  saves that radius; an API-created POI without `unlock_radius_m` receives it; existing
  POIs are unchanged; child role cannot change the setting.
- Importer run after changing the setting uses the new default (per the decided option).
- `npm test` passes.

---

## U-005 — Reusable library for POIs, stops and other trip content

**Status:** idea · **Priority:** medium · **Area:** server (schema/API/copy service), client (parent editors + library UI)

### Problem

Every stop, POI, choice group, choice, and image belongs to exactly one trip. Families
tend to reuse the same places across trips — grandparents' house, a favourite diner,
regular highway curiosities, a standard "overnight stop" or choice prompt. Today the only
way to reuse anything is **Duplicate** on an entire trip (then delete everything not
wanted) or re-enter it by hand; there is no way to save an individual POI/stop and add
it to another trip later.

### Current behaviour (as of this writing)

- Definition rows are strictly trip-scoped: `legs.trip_id NOT NULL`,
  `stops.leg_id NOT NULL`, `pois.trip_id NOT NULL`, `choice_groups.stop_id`,
  `choices.group_id`, and images target exactly one stop/poi/choice
  (`docs/spec-db.md §2`, `server/db/migrations/0001_init.sql`), all cascading from the
  trip.
- The only copy path is whole-trip duplication: `duplicateTrip()`
  (`server/repositories/trip_content_repository.js:215-…`) deep-copies legs, stops,
  POIs, choice groups, choices, and trip-specific time references (it does **not** copy
  images), exposed as `POST /api/trips/:id/duplicate`
  (`server/routes/trip_routes.js:174-188`) and the Trip List **Duplicate** button
  (`src/parent/trip_list.js:68, 131-142`).
- There is a precedent for a shared catalogue: `time_references.trip_id IS NULL` marks
  shared entries, returned alongside trip-specific ones
  (`trip_content_repository.js:113-120, 206-207`, `docs/spec-api.md:82-83`).
- `server/scripts/import_v1_trip.js` is a one-off per-trip JSON import path, not a
  reusable library.
- No library/template tables or API endpoints exist, and there is no endpoint to copy a
  single stop/POI between trips.

### Desired behaviour

- A parent can **save** a stop or POI (and, later, a choice group / leg) to a reusable
  library from the trip editor, and **add** a library item to any trip at a chosen place
  (leg for POIs/stops, stop for choice groups), without leaving the trip editor.
- Adding a library item creates an independent copy in the destination trip, so editing
  it in one trip (or editing the library entry) does not change existing trips or
  already-started runs — matching the existing rule that definition rows are never
  rewritten by live edits.
- Items carry everything needed to use them: coordinates, description, trivia, category,
  `unlock_radius_m`, `stop_type`, ordering hints, and — per decision — images.
- Library management (list, rename, delete) is available to parents; children cannot
  change library content (their existing read-only/trip-view behaviour is unaffected).
- Existing trips, runs, duplicate-trip behaviour, and the V1 importer continue to work
  unchanged.

### Proposed design (to refine before implementation)

1. **Data model (new migration, numbered after U-001's if both land):** choose one of:
   - **Option A — dedicated library tables (recommended):** `library_pois`,
     `library_stops`, `library_choice_groups`/`library_choices` (or a simple
     `kind` + JSON payload table if we prefer minimal schema), with `created_by`/
     `updated_at` and an optional `source_trip_id` for provenance. Images either have
     library-target columns or are copied on instantiate.
   - **Option B — reuse existing tables with `trip_id NULL`:** requires nullable
     `trip_id` on `pois`, nullable `leg_id`/no-leg handling on `stops`, plus filtering
     every existing list/ownership query — more invasive and riskier for run/duplication
     logic. Prefer Option A.
2. **API (update `docs/spec-api.md`):**
   - `GET /api/library` (auth) — list library items (kind, name, short summary).
   - Parent-only mutations: e.g. `POST /api/library` with `{ kind, source_id }` to
     snapshot an existing trip item (and/or `{ kind, ...fields }` to create directly),
     `PATCH /api/library/:id`, `DELETE /api/library/:id`.
   - Parent-only instantiate: either `POST /api/trips/:id/library/:itemId` with
     placement (`leg_id`, `sort_order`; or `stop_id` for choice groups), or add
     `from_library_id` support to the existing stop/POI create routes.
   - Ownership: single-family deployment today; enforce `requireParent` on all writes
     and reuse the trip-ownership check when snapshotting from a trip. Keep the copy
     inside one transaction so a failure leaves no partial rows.
3. **Copy semantics:** on instantiate, deep-copy the definition row (stops also copy
   their choice groups/choices; POIs copy `trivia`, `unlock_radius_m`, etc.). Decide
   image handling: copy image rows + files through `image_service` (new ids, same
   files) or let library items reference images and copy on insert; verify the
   "exactly one target" image invariant either way.
4. **Client UI:**
   - Stop editor and POI editor: **Save to library** button (snapshots the saved item);
     optionally **Add to another trip…** picker.
   - Stops/POIs tabs (or a new **Library** tab in the parent workspace): **Add from
     library** flow that picks destination leg/stop and appends at the end (reorderable
     as usual), plus a library list with Edit/Delete.
   - Errors surface inline via `errorText()` like the existing editors; new module(s)
     added to `APP_SHELL` in `service-worker.js`.
5. **Tests:** server tests for library CRUD (parent allowed / child 403), snapshot from
   a trip (including ownership check and "source trip unchanged"), instantiate into a
   target trip (fields copied, source and library unchanged, choices/images as
   decided), and a regression test that `duplicateTrip` and run creation are unaffected.
   Client tests for the pure payload/placement helpers.

### Open decisions

- **Copy-on-insert vs live templates:** snapshots (recommended, keeps history/runs
  stable) or linked library entries that update all trips when edited?
- **Scope of types:** POIs and stops first? Include choice groups/choices, whole legs,
  and images now or as follow-ups? (Time references are already shareable.)
- **Images:** copy image rows/files on instantiate, or leave images trip-local?
- **UI placement:** buttons inside the existing editors vs a dedicated Library screen/tab
  — or both?
- **Deletion/renaming:** deleting a library item must not affect trips that already
  copied it; deleting a trip that was the snapshot source must keep the library entry
  (recommend copying all fields at snapshot time, `source_trip_id` set NULL).

### Verification

- Save a POI (and a stop with a choice group) from Trip A → it appears in the library.
- Add the library POI to a leg of Trip B → independent row with same fields; edit it in
  Trip B → Trip A and the library entry are unchanged; edit/delete the library entry →
  Trip B is unchanged.
- Images (if in scope) display correctly on the copied item and are cleaned up on
  delete.
- Child account cannot create/update/delete library items (403); Duplicate trip and
  starting a run on Trip B still work; `npm test` passes.

---

## U-006 — Shared GPS source via external webhook (OwnTracks)

**Status:** in progress · **Priority:** high · **Area:** server (webhook endpoint + settings), client (follow/shared-position mode)

**Implementation plan:** [`docs/plan-u-006-shared-gps.md`](plan-u-006-shared-gps.md)
(target branch `feature/u-006-shared-gps`). **Decisions locked:** when shared GPS mode is
configured and a fresh shared position exists, all child devices follow the shared source
(parent device in Child View acts as the beacon); position polling is shortened to a
lightweight 5 s request while shared mode is active; single app-wide setting
`gps_source.mode = device|shared` with a parent-managed token in `app_settings`; no DB
migration.

**Progress:** Implementation delivered on `feature/u-006-shared-gps` — parent settings API
(`/api/settings/gps-source`, token rotation), `/api/runs/active/position` 5 s polling,
OwnTracks webhook (`POST /api/hooks/owntracks/:token`), `gps_source` on
`GET /api/runs/active`, server-side position strip for non-parent state writes in shared
mode, client `location_source` helpers + `run_sync` position polling + `main.js`
follow/beacon/fallback logic, and the parent Shared GPS panel. Automated tests added.
Remaining: execute the plan's manual device verification (tablet following a parent phone,
OwnTracks HTTP mode) and record the outcome. Cross-refs: U-002 device guide
([`docs/device-setup.md`](device-setup.md) §5 covers parent setup and the
`/api/hooks/*` proxy bypass).

### Problem

Every child device must produce its own usable geolocation fix. Wi-Fi-only iPads and
Kindle Fire tablets have no GPS hardware and often get no fix or one worse than the
10 000 m accuracy limit (`src/services/location_service.js:3-7, 136-143`), so they sit
on "Waiting for GPS…" and fall back to Demo Mode — which is local-only and never updates
the shared run. Yet the whole family is in the **same vehicle on the same trip**, so one
good GPS source on a parent's phone could drive every device.

### Current behaviour (as of this writing)

- Each child client tracks its own position via `startRealTracking()` (`location_service.js`),
  computes progress, current leg/stop, deviation, and POI proximity locally (`src/main.js`),
  and PATCHes `last_lat` / `last_lng` / `last_gps_at` / `progress` / `cur_leg` / `cur_stop`
  to `/api/runs/:id/state` (throttled to 25 s, `src/services/run_sync.js`).
- The server stores that shared position on `trip_runs`, with a newest-timestamp-wins
  stale guard (`updateRunState`, `server/repositories/run_state_repository.js:117-183`) —
  it already has the shape of a single "run position" that any source could write.
- All child devices poll `GET /api/runs/active` every **45 s**
  (`DEFAULT_POLL_INTERVAL_MS`, `run_sync.js:31, 174-178`). `run_adapter.js` exposes
  `lastLat` / `lastLng` / `lastGpsAt` (`:210-211`), but `main.js` `onRunUpdated`
  (`:217-254`) only applies parent edits/choices — the van marker moves solely from
  **local** fixes or Demo Mode; server position is not consumed as a location source.
- There is no inbound location webhook route. `/api/*` routes require a session cookie/
  bearer token or proxy identity headers (`server/middleware/auth.js`); only
  `/api/health`, `/api/config`, and auth status/setup/login are unauthenticated.
- Deployments with `AUTH_MODE=proxy|both` behind Authelia/Authentik would need a proxy
  bypass rule for any unauthenticated webhook path.
- Server-side geometry helpers already exist (`shared/geo_utils.js`: `haversineMeters`,
  `distanceToPolylineMeters`), so computing progress/leg from a webhook fix is feasible
  on the server.

### Desired behaviour

- One good GPS source per run drives **all** devices: a parent phone (or any GPS-capable
  device) supplies the van position; GPS-less/crappy-GPS tablets display the same moving
  van, dashboard, progress, arrival behavior, and discovery proximity.
- Two paths share the same client capability:
  - **Phase A (no external app):** "follow the shared position" — a parent opens the app
    (Child View) on their phone; its existing state PATCH acts as the beacon, and other
    devices consume `trip_runs.last_lat/lng`.
  - **Phase B (background phone):** an optional inbound webhook (OwnTracks HTTP mode
    first) lets a parent's phone push fixes without keeping the web app open.
- Staleness/freshness follows existing rules: shared fixes older than ~120 s or older
  than the stored `last_gps_at` are ignored; if the source stops, devices dead-reckon
  briefly from recent speed then show "Waiting for GPS…". The parent panel can show
  last update time/source.
- Discoveries stay per-user events gated by distance from the shared position (pairs
  with U-001). Demo Mode and existing single-device GPS behavior are unchanged.

### Proposed design (to refine before implementation)

1. **Client shared-position follower (shared by Phase A and B):**
   - Add a pure helper (e.g. `pickLocationSource({ localFix, sharedFix, now })`) that
     chooses the shared position when the device has no fresh local fix (or when shared
     mode is enabled) and enforces the 120 s staleness rule; feed accepted shared fixes
     into the existing `handleLocationUpdate()` path in `src/main.js` as non-estimated
     fixes (lat/lng/accuracy/timestamp; ISO `last_gps_at` → ms).
   - `onRunUpdated` (or `run_sync.pollOnce`) compares `run.last_gps_at` against the last
     applied shared timestamp and calls the handler on change.
   - Precedence policy (see decisions) to avoid marker jumping between local and shared
     fixes; optionally a parent setting `GPS source: auto | shared | own device` and a
     small UI hint ("Using shared GPS from parent phone · updated 12 s ago").
   - Latency: 45 s polling is coarse for a moving dashboard — consider a shorter poll or
     SSE/WebSocket while a run is active (decide whether to bundle here or defer).
   - Speed for dead-reckoning/deviation reroute: derive from successive shared fixes, or
     accept webhook `vel` (OwnTracks km/h) if provided.
2. **Phase A (beacon):** no server change needed for position transport — any device in
   Child View already PATCHes `/api/runs/:id/state`. Add the follower mode + guidance
   (parent opens Child View on their GPS phone, keeps it foreground/charged).
3. **Phase B (webhook):**
   - New unauthenticated-but-tokenised route, e.g.
     `POST /api/hooks/location/:runId/:token` (or `/api/hooks/owntracks/:token` for the
     active run), mounted without `requireAuth` and validating its own secret
     (constant-time compare; token from an `app_settings` key with parent generate/rotate/
     disable UI, or a `.env` value such as `LOCATION_WEBHOOK_TOKEN` for headless setups).
     Reject ended/unknown runs; rate-limit; never log the token; only touch position
     fields (`last_lat/lng/gps_at`), never definitions/discoveries/choices.
   - OwnTracks adapter: read OwnTracks "HTTP mode" JSON (`_type: "location"`, `lat`,
     `lon`, `tst`, `acc`, optional `vel`, `cog`, `tid`, `batt`); ignore other `_type`s
     (e.g. `cmd`/`transition`/`waypoint`) with 200 so the app doesn't retry-storm;
     convert `tst` (epoch seconds) to ISO; validate coordinate ranges and accuracy.
     Response: simple 200 JSON (OwnTracks does not need a body for location messages).
   - Reuse `updateRunState()` so the newest-timestamp-wins guard applies; optionally
     derive `progress` / `cur_leg` / `cur_stop` server-side from `route_geom` using
     `distanceToPolylineMeters` so devices don't each guess differently.
   - Deployment notes: the phone must reach the homelab over HTTPS (public reverse proxy
     or always-on WireGuard/Tailscale; a public CA cert is strongly preferred for
     OwnTracks iOS/Android); with `AUTH_MODE=proxy|both` add a reverse-proxy bypass for
     `/api/hooks/*`. Token-in-URL can appear in proxy access logs — document and
     recommend rotating it per trip/run if that matters.
   - Other clients (Traccar Client, GPSLogger, Home Assistant) can follow later via a
     generic `{lat, lng, tst, acc}` adapter.
4. **Tests:**
   - Server: webhook auth (missing/wrong token → 401/404), OwnTracks payload parsing
     (location accepted; non-location ignored), stale `tst` ignored via existing guard,
     coordinates/accuracy validation, non-active run rejected, ended run token no longer
     works (if per-run), rate limit.
   - Client: `pickLocationSource` unit tests (fresh local vs stale local vs fresh/stale
     shared, precedence modes, timestamp parsing); `run_adapter`/`main.js` update logic
     tested via pure helpers; existing location tests remain green.

### Alternatives considered

- **Phone hotspot:** does not share GPS; no help for tablets.
- **Native app wrapper:** much heavier than a webhook; not recommended.
- **MQTT broker:** OwnTracks can publish via MQTT, but that adds a broker dependency;
  HTTP webhook to the existing server is simpler.

### Open decisions

- Ship Phase A first (no external app/config), then Phase B, or both together? (The
  client follower is shared, so Phase A is the smaller slice.)
- Precedence: when a shared source is configured/available, should all devices follow it
  (simplest, consistent progress) or prefer each device's own fresh GPS and fall back to
  shared?
- Token model: `.env` secret, parent-UI setting (generate/rotate), or per-run token
  embedded in the run start response? Per-run avoids an old URL corrupting a future run.
- Polling cadence vs SSE: is 45 s shared-position refresh acceptable for v1, or
  shorten/stream for this mode?
- Compute progress/cur_leg/cur_stop on the server from `route_geom` (single source of
  truth) or keep client-side computation from the shared fix?
- Should the parent live-run panel show GPS source, accuracy, and last-seen time?

### Verification

- **Phase A:** start a run; open Child View on a phone (beacon); on a tablet with
  location denied, the van marker/dashboard still update from the shared position and
  a nearby POI unlocks within its radius.
- **Phase B:** configure OwnTracks HTTP mode to the webhook URL (valid token) → run
  position updates while the web app is closed on the phone; a location POST with a bad
  token is rejected; stale/replayed messages do not move the marker backwards; stopping
  OwnTracks leads to dead-reckon then "Waiting for GPS…" after the staleness window;
  starting a new run rejects the previous run's token/URL (if per-run).
- Existing local-GPS child behavior and Demo Mode unchanged; `npm test` passes.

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
