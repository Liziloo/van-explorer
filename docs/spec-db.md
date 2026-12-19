# Van Explorer — DB & Layout Spec (v2)

From docs/architecture.md §2,6,7,10,11,23. SQLite (better-sqlite3), sequential SQL
migrations in server/db/migrations. Types: INT=INTEGER, TXT=TEXT, R=REAL. All ids/PKs/FKs
INT; `x FK t` = FK→t(id); `NULL`=nullable; times = TXT ISO-8601 UTC; `[a|b]` = enum (§4).

## 1. Target Layout

van-explorer/
├── index.html, src/, styles/, service-worker.js # vanilla ES6 + Leaflet client (repo root)
├── server/ # Node+Express+better-sqlite3; serves /api/_ and the static frontend
│ ├── config.js, app.js, index.js # config; routes+middleware wiring; entry/listen
│ ├── db/migrations/ # 0001_init.sql, 0002_runs.sql, 0003_settings.sql, 0004_images_exact_target.sql, 0005_run_pois_status.sql, 0006_run_discoveries_user_set_null.sql
│ ├── repositories/ # per-table data access
│ ├── services/ # route, image, …
│ ├── routes/ # /api/_ handlers
│ ├── middleware/ # auth, errors
│ └── scripts/ # seed/one-off utilities
├── shared/ # isomorphic: enum constants, validators, time-ref formatting
└── tests/ # node --test: server API (supertest, sqlite :memory:), shared helpers, client modules

## 2. Definition Tables (editable plan, §6.1)

users(id, username TXT UNIQUE, email TXT NULL, display_name, password_hash NULL,
external_id NULL, role [parent|child], created_at)
sessions(id, user FK users, token TXT UNIQUE, created_at, expires_at)
trips(id, owner FK users, name, description, sort_order INT, created_at, updated_at)
legs(id, trip FK trips, name, sort_order)
stops(id, leg FK legs, name, lat R, lng R, city NULL, county NULL, state NULL,
stop_type NULL, description, sort_order) # §10
pois(id, trip FK trips, leg FK legs NULL, name, lat R, lng R, description, category,
trivia NULL, unlock_radius_m INT, sort_order) # §10
choice_groups(id, stop FK stops, name, prompt_text NULL, is_active INT, sort_order) # §10: only stops hold choices
choices(id, group FK choice_groups, label, value, sort_order)
time_references(id, trip FK trips NULL, name, minutes INT, icon) # §17: configurable kid-time catalog; trip NULL = shared entries
images(id, owner FK users, stop FK stops NULL, poi FK pois NULL, choice FK choices NULL,
file, web NULL, thumb NULL, ext_url NULL, content_type, width INT, height INT,
created_at) # §11
CHECK(exactly one of stop|poi|choice set); target FKs ON DELETE CASCADE (rows removed with their stop/poi/choice); multiple images/location = repeated rows.

## 3. Run Tables (one row-set per journey; copied from definition at run start, §7)

trip_runs(id, trip FK trips, user FK users, status [active|paused|ended], title,
started_at, ended_at NULL, cur_leg FK run_legs NULL, cur_stop FK run_stops NULL,
last_lat R NULL, last_lng R NULL, last_gps_at NULL,
progress R, route_ver INT, route_geom TXT NULL, route_dist_m INT NULL,
route_dur_s INT NULL, route_updated_at NULL)
run_legs(id, run FK trip_runs, def FK legs NULL, name, sort_order)
run_stops(id, description, run FK trip_runs, leg FK run_legs, def FK stops NULL, name, lat R, lng R,
city NULL, county NULL, state NULL, stop_type NULL, image FK images NULL,
sort_order, status [planned|active|completed|skipped])
run_pois(id, description, category, run FK trip_runs, def FK pois NULL, leg FK run_legs NULL, name, lat R, lng R,
trivia NULL, unlock_radius_m INT, image FK images NULL, sort_order,
status [hidden|discovered])
run_choice_groups(id, run FK trip_runs, stop FK run_stops, def FK choice_groups NULL,
name, prompt_text NULL, is_active INT)
run_choices(id, run FK trip_runs, group FK run_choice_groups, def FK choices NULL,
label, image FK images NULL)
run_choice_states(id, run FK trip_runs, group FK run_choice_groups UNIQUE,
selected_choice FK run_choices NULL, user FK users NULL,
status [available|selected|responded], selected_at NULL,
responded_at NULL, response NULL, client_mutation_id TXT NULL UNIQUE)
run_discoveries(id, run FK trip_runs, poi FK run_pois, user FK users NULL, discovered_at,
note NULL, client_mutation_id TXT NULL UNIQUE, UNIQUE(run, poi)) # user SET NULL on delete
route_cache(id, cache_key TXT UNIQUE, geom TXT, dist_m INT, dur_s INT, created_at)

## 4. Enums

users.role: parent | child
trip_runs.status: active | paused | ended
run_stops.status: planned | active | completed | skipped
run_pois.status: hidden | discovered
run_choice_states.status: available | selected | responded # §9

## 5. Invariants

- def FK NULL on run\_\* = created during travel (§8); definition rows are never mutated.
- Choice/discovery state lives only on run\_\* tables; parent edits never rewrite history.
- route_cache: one row per cache_key (trip/run/leg/segment scope); dist_m/dur_s in m/s (§15).
- Parent/child authz enforced server-side; no Google keys in frontend (§26).
- Trip sharing (§22) is future work; only owner FK for now.
- Only one active/paused run exists at a time.
- Images must have exactly one target (stop|poi|choice).
- Hidden POI data is returned to authenticated clients and hidden by the UI until discovery (single-family trusted deployment).
- `app_settings` stores generic JSON settings (no dedicated table): `theme` (theme object), `custom_themes` (array), and `gps_source` (`{ mode: [device|shared], token (64 hex), token_created_at, updated_at }`) for the shared GPS source / OwnTracks webhook token (U-006; default mode `device`, no schema change).
