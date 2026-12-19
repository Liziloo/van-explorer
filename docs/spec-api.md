# API Specification (v2)

Contract for `server/routes/*` against `docs/spec-db.md` (v2). Auth levels: `public` = no
session; `auth` = any valid session (parent or child); `parent` = `users.role = 'parent'`.
Authorization is enforced server-side on every route; parent definition mutations act only on rows owned by the caller, while in V2 single-family mode any authenticated parent or child can read trips, the active run and its images, and `POST /api/runs/:id/route` is allowed for any authenticated user; hidden POI data is returned in full and hidden by the client UI until discovery (multi-family trip sharing, spec-db §22, is future work). Kid mutations carry
`client_mutation_id` (stored UNIQUE on `run_discoveries` / `run_choice_states`): resending
the same id returns the stored result (idempotent).

## Environment Variables

| Variable                | Description                                                         | Default          |
| ----------------------- | ------------------------------------------------------------------- | ---------------- |
| `PORT`                  | Server port                                                         | `3000`           |
| `NODE_ENV`              | `development` \| `production`                                       | `development`    |
| `DB_PATH`               | SQLite database file                                                | `./data/app.db`  |
| `UPLOAD_DIR`            | Local image storage directory                                       | `./data/uploads` |
| `AUTH_MODE`             | `local` \| `proxy` \| `both`                                        | `local`          |
| `TRUSTED_PROXY_IPS`     | Comma-separated trusted proxy IPs (used by `proxy`/`both`)          | `127.0.0.1`      |
| `GOOGLE_ROUTES_API_KEY` | Google Maps Routing key; server-side only, never sent to the client | —                |
| `PHOTON_URL`            | Photon geocoding endpoint (server-side only; may be self-hosted)    | `https://photon.komoot.io/api` |
| `TILE_URL`              | Public OSM-compliant map tile URL template                          | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` |
| `GEOCODE_USER_AGENT`    | Server-side `User-Agent` for Nominatim requests                     | `VanExplorer/2.0 (self-hosted road-trip app)` |

## System & Auth

| Method | Path               | Auth   | Request                                                        | Response                                        |
| ------ | ------------------ | ------ | -------------------------------------------------------------- | ----------------------------------------------- |
| GET    | `/api/health`      | public | —                                                              | `status: "ok"`, `db: "ok"`                      |
| GET    | `/api/config`      | public | —                                                              | `env`, `appVersion`, `tileUrl` (never secrets or API keys) |
| POST   | `/api/auth/login`  | public | `username`, `password`                                         | `token`, `user_id`, `role` (also sets session cookie) |
| POST   | `/api/auth/logout` | auth   | (session)                                                      | `success`                                       |
| GET    | `/api/auth/me`     | auth   | —                                                              | `user_id`, `username`, `display_name`, `role`   |
| GET    | `/api/auth/status` | public | —                                                              | `setup_required` (true only when no users exist and `AUTH_MODE` is `local` or `both`) |
| POST   | `/api/auth/setup`  | public | `username`, `display_name?`, `password`                        | `token`, `user_id`, `role` (`parent`; also sets session cookie); `409 {"error":"setup_already_complete"}` once any user exists; `403 {"error":"forbidden","reason":"setup_unavailable"}` in `proxy` mode |
| GET    | `/api/users`       | parent | —                                                              | list: `user_id`, `username`, `display_name`, `role`, `created_at`, `has_password` (never `password_hash`/`external_id`) |
| POST   | `/api/users`       | parent | `username`, `display_name`, `role` (parent\|child), `password` | `user_id`                                       |
| DELETE | `/api/users/:id`   | parent | —                                                              | `success`; deletes the account (sessions revoked), transfers owned trips/images/runs to the caller, keeps choice/discovery history with `user_id` set NULL; `409 {"error":"cannot_delete_self"}` when deleting your own account |

No public self-registration: `POST /api/auth/register` is removed. On a fresh install, the first
`parent` account is claimed through `POST /api/auth/setup` (allowed only while the users table is
empty, and only in `local`/`both` modes). Afterwards accounts are created by a parent via
`POST /api/users` (the parent **Manage Users** screen) or provisioned in `proxy` mode.

## Authentication & Errors

- Session/Token: `POST /api/auth/login` stores a token in `sessions` (`token` UNIQUE, `expires_at`), sets an `HttpOnly`, `SameSite=Lax` session cookie with `Max-Age` (~7 days), `Secure` in production (so browser requests and `<img src>` tags authenticate automatically), and also returns a Bearer token (`Authorization: Bearer <token>` is accepted on subsequent requests). Failed logins are throttled per username+IP (5 failures per 15 minutes), returning `429 {"error":"too_many_requests"}`.
- `AUTH_MODE`: `local` = credentials only; `proxy` = identity must come from a trusted proxy
  (IPs in `TRUSTED_PROXY_IPS`); `both` = either source is accepted.
- Errors are JSON: `401 {"error":"unauthorized"}`; `403 {"error":"forbidden","reason":"role|owner|setup_unavailable"}`;
  `404 {"error":"not_found"}` (also for rows not owned by the caller);
  `400 {"error":"invalid","field":"<name>"}` on bad payloads;
  `409 {"error":"setup_already_complete"|"cannot_delete_self"}` (setup after a user exists; deleting your own account);
  `429 {"error":"too_many_requests"}` (login throttle);
  `502 {"error":"routing_provider_error"}` (routing provider failure);
  `503 {"error":"routing_unavailable"}` (route, routing not configured);
  `503 {"error":"geocoding_unavailable"}` (geocode, provider unreachable/malformed).

## Trip Definition

| Method | Path                       | Auth   | Request                              | Response                                                                                |
| ------ | -------------------------- | ------ | ------------------------------------ | --------------------------------------------------------------------------------------- |
| GET    | `/api/trips`               | auth   | —                                    | list: `id`, `name`, `description`, `sort_order`, `updated_at`                           |
| GET    | `/api/trips/:id`           | auth   | —                                    | full hydrated trip: legs→stops→choice_groups→choices, pois, image refs, time_references |
| POST   | `/api/trips`               | parent | `name`, `description?`, `sort_order` | `trip_id`                                                                               |
| PATCH  | `/api/trips/:id`           | parent | `name`, `description`, `sort_order`  | updated trip                                                                            |
| DELETE | `/api/trips/:id`           | parent | —                                    | `success` (cascades to definition rows)                                                 |
| POST   | `/api/trips/:id/duplicate` | parent | `name`?                              | new `trip_id` (deep copy incl. stops, POIs, choices)                                    |

Nested definition CRUD (all `parent`; reorder = PATCH with new `sort_order`):
| Method | Path (entity routes) | Auth | Request | Response |
|--------|----------------------|------|---------|----------|
| GET | `/api/trips/:id/legs`, `/legs/:legId/stops`, `/legs/:legId/pois` | parent | — | lists in `sort_order` |
| POST / PATCH / DELETE | `/api/trips/:id/legs` (create),`/api/legs/:legId` (update/delete) | parent |`name`, `sort_order`/ — |`leg_id`/ updated leg /`success` |
| POST | `/api/legs/:legId/stops` | parent | `name`, `lat`, `lng`, `city?`, `county?`, `state?`, `stop_type?`, `description?`, `sort_order` | `stop_id` |
| PATCH / DELETE | `/api/stops/:stopId` | parent | fields above / — | updated stop / `success` |
| POST | `/api/stops/:stopId/choice-groups` | parent | `name`, `prompt_text?`, `is_active` (0\|1), `sort_order` | `choice_group_id` |
| PATCH / DELETE | `/api/choice-groups/:choiceGroupId` | parent | fields above / — | updated group / `success` |
| POST | `/api/choice-groups/:choiceGroupId/choices` | parent | `label`, `value?`, `sort_order` | `choice_id` |
| PATCH / DELETE | `/api/choices/:choiceId` | parent | fields above / — | updated choice / `success` |
| POST | `/api/trips/:id/pois` | parent | `name`, `lat`, `lng`, `description?`, `category?`, `trivia?`, `unlock_radius_m?`, `leg_id?`, `sort_order` | `poi_id` |
| PATCH / DELETE | `/api/pois/:poiId` | parent | fields above / — | updated POI / `success` |
| GET | `/api/time-references` | auth | — | kid-time catalog: `id`, `trip_id` (null = shared), `name`, `minutes`, `icon` |
| POST | `/api/time-references` | parent | `name`, `minutes`, `icon?`, `trip_id?` (null = shared entry) | `time_reference_id` |
| PATCH / DELETE | `/api/time-references/:timeReferenceId` | parent | fields above / — | updated ref / `success` |

Per spec-db §10: only stops hold choices — there is no POI choice-group route.

## Geocode

| Method | Path                    | Auth   | Request      | Response                                                                              |
| ------ | ----------------------- | ------ | ------------ | ------------------------------------------------------------------------------------- |
| GET    | `/api/geocode`          | parent | `q` (required, non-empty) | `{ results: [{ display_name, lat, lng, city, county, state }] }` (server-side Nominatim); `503 {"error":"geocoding_unavailable"}` |
| GET    | `/api/geocode/suggest`  | parent | `q` (required, non-empty) | `{ results: [{ display_name, lat, lng, city, county, state }] }` (server-side Photon) |

`q` validation is identical for both endpoints (`400 {"error":"invalid","field":"q"}` when
missing/blank). Geocode requests are made server-side only using `GEOCODE_USER_AGENT` /
`PHOTON_URL`.

## Theme

| Method | Path                       | Auth   | Request                        | Response                            |
| ------ | -------------------------- | ------ | ------------------------------ | ----------------------------------- |
| GET    | `/api/theme`               | public | —                              | `{ theme, presets, customPresets }` |
| PUT    | `/api/theme`               | parent | theme object or `{ theme }`    | `{ theme }`                         |
| POST   | `/api/theme/presets`       | parent | preset payload                 | `201 { preset, customPresets }`     |
| DELETE | `/api/theme/presets/:id`   | parent | —                              | `200 { customPresets }`             |

Theme objects contain `bgDark`, `secondary`, `accent`, `accentWarm`, `danger` (each a `#rrggbb`
hex string), validated server-side on save.

## Images

| Method | Path                    | Auth   | Request                                                                                                   | Response                                                |
| ------ | ----------------------- | ------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| POST   | `/api/images`           | parent | multipart upload or `ext_url`; exactly one of `stop_id` / `poi_id` / `choice_id`, `web?` | `image_id`, `width`, `height`, `content_type`           |
| GET    | `/api/images/:id`       | auth   | —                                                                                                         | full web-resized image bytes                            |
| GET    | `/api/images/:id/meta`  | auth   | —                                                                                                         | image JSON metadata (incl. `owner`, refs, `created_at`) |
| GET    | `/api/images/:id/thumb` | auth   | —                                                                                                         | thumbnail bytes (or generated on first request)         |
| DELETE | `/api/images/:id`       | parent | —                                                                                                         | `success` (owner-only)                                  |

Image validation & cascade rules:
- `POST /api/images` requires exactly ONE of `stop_id` / `poi_id` / `choice_id`; zero or more than
  one returns `400 {"error":"invalid","field":"target"}`.
- `ext_url` must be an `https` URL; otherwise `400 {"error":"invalid","field":"ext_url"}`.
- Undecodable uploads return `400 {"error":"invalid","field":"image"}`.
- Deleting a trip, stop, POI or choice cascades its image rows (deleting a trip also removes the
  associated image files from disk).

## Runs, State, Choices, Routing

| Method | Path                                           | Auth   | Request                                                                                                                                                                       | Response                                                                                                                                                                                                               |
| ------ | ---------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/trips/:id/runs`                          | parent | `title`?                                                                                                                                                                      | `run_id` — definition rows copied into `run_*` tables (snapshot); ends any existing active/paused run (only one active run at a time); new run starts `active` |
| GET    | `/api/runs/active`                             | auth   | —                                                                                                                                                                             | full hydrated active run: run_legs→run_stops (status, image), run_pois (returned in full incl. `name`/`trivia`/`description`; `run_pois.status` is `hidden`\|`discovered`; hiding hidden POI data is a client UI concern), run_choice_groups→run_choices, run_choice_states, run_discoveries, plus `time_references`, and top-level `gps_source` (`device`\|`shared`) |
| PATCH  | `/api/runs/:id`                                | parent | `status` (active\|paused\|ended), `title`; mid-run edits: add/rename/reorder/skip `run_stops`/`run_legs` via `stops: [...]` (add/update/skip, `def` null = created in travel) | updated run summary; stop edits validate fields (`400` with field `name`/`lat`/`lng`) and leg ownership (`400` with `field: leg_id`) |
| PATCH  | `/api/runs/:id/state`                          | auth   | `last_lat?`, `last_lng?`, `last_gps_at?`, `progress?`, `cur_leg?`, `cur_stop?`                                                                                                | updated state fields; validates `cur_leg`/`cur_stop` belong to the run. When `gps_source.mode = 'shared'` and the caller is not `parent`, `last_lat`/`last_lng`/`last_gps_at` are stripped from the payload (progress/leg/stop still apply, response still 200) |
| POST   | `/api/runs/:id/discoveries`                    | auth   | `run_poi_id`, `discovered_at?`, `note?`, `client_mutation_id`                                                                                                                 | stored `run_discoveries` row (POI set to `discovered`)                                                                                                                                                                 |
| POST   | `/api/runs/:id/choice-groups/:groupId/select`  | auth   | `run_choice_id`, `client_mutation_id`                                                                                                                                         | stored `run_choice_states` row (`status` → `selected`)                                                                                                                                                                 |
| POST   | `/api/runs/:id/choice-groups/:groupId/respond` | parent | `response`                                                                                                                                                                    | `run_choice_states` row (`status` → `responded`, `responded_at`)                                                                                                                                                       |
| POST   | `/api/runs/:id/route`                          | auth   | `lat`, `lng`; `force` (accepted only for `parent`)                                                                                                                            | `route_geom`, `route_dist_m`, `route_dur_s`, `route_ver`, `frozen` (true if run not active OR routing provider fails and previous cached route is preserved); allowed for any authenticated member; errors `502 {"error":"routing_provider_error"}` / `503 {"error":"routing_unavailable"}` |

## Shared GPS (U-006)

One GPS source (a parent phone acting as an in-app beacon, or an OwnTracks HTTP-mode
webhook) can drive every child device. Settings live in `app_settings` under key
`gps_source` (`{ mode, token, token_created_at, updated_at }`, default mode `device`);
there is no schema migration. Any authenticated member may read the shared position for
display, but only parents manage these settings or rotate the token; the token itself is
never returned by child-facing endpoints.

| Method | Path                                   | Auth             | Request                                | Response                                                                 |
| ------ | -------------------------------------- | ---------------- | -------------------------------------- | ------------------------------------------------------------------------ |
| GET    | `/api/settings/gps-source`             | parent           | —                                      | `200 { mode: 'device'\|'shared', token, webhook_path, updated_at }`      |
| PATCH  | `/api/settings/gps-source`             | parent           | `{ mode: 'device'\|'shared' }`         | `200` same shape as GET; `400 {"error":"invalid","field":"mode"}`        |
| POST   | `/api/settings/gps-source/rotate-token`| parent           | `{}` (body optional)                   | `200` same shape as GET with a new token                                 |
| GET    | `/api/runs/active/position`            | auth (parent/child) | —                                   | `200 { run_id, status, gps_source, last_lat, last_lng, last_gps_at, progress, cur_leg, cur_stop }`; `404 {"error":"not_found"}` when no active/paused run |
| POST   | `/api/hooks/owntracks/:token`          | token in path (no session) | OwnTracks JSON (see below)  | `200 []` for token-valid requests; `401 {"error":"unauthorized"}` invalid/missing token; `429 {"error":"rate_limited"}` when rate limited |

Changes to existing endpoints:

- `GET /api/runs/active` adds top-level `gps_source: 'device' | 'shared'`.
- `PATCH /api/runs/:id/state` strips `last_lat`/`last_lng`/`last_gps_at` for non-parent
  callers while `gps_source.mode = 'shared'` (see the Runs table above).

### OwnTracks webhook payload (HTTP mode)

OwnTracks HTTP mode POSTs JSON objects to `/api/hooks/owntracks/:token`. The endpoint
updates whichever run is active/paused (one global token, not per-run) and always answers
`200 []` after a valid token so the phone clears its spool.

- `_type`: only `"location"` is processed; any other `_type` (`cmd`, `transition`,
  `waypoint`, `lwt`, `steps`, …) is ignored (`200 []`, no state change).
- `lat` / `lon`: finite numbers within `-90..90` / `-180..180`; invalid values are ignored.
- `tst`: epoch **seconds** (converted to an ISO string for `last_gps_at`). Older/equal to
  the stored `last_gps_at` is ignored by the existing newest-timestamp-wins guard.
- `acc`: optional; when numeric and `> 10000` (or `< 0`) the fix is ignored, matching the
  client's accuracy gate.
- Optional fields (`vel`, `cog`, `alt`, `batt`, `tid`) are accepted and ignored in v1.
- When the run has `route_geom`, `progress` / `cur_leg` / `cur_stop` are derived
  server-side from the fix (skipped when the timestamp is stale).
- Malformed JSON returns `400 {"error":"invalid","field":"body"}` via the global JSON
  error handler. Requests are rate-limited per IP+token (~30 requests / 10 s) and the
  token is never logged.

## Conventions & Invariants

- **Ownership**: parent edits/deletes require trips.owner/images.owner; in V2 single-family mode any authenticated user can read trips, the active run and its images, and submit run state/discoveries/choices, and `POST /api/runs/:id/route` is allowed for any authenticated user, but only parents can mutate definitions; hidden POI data is returned in full and hidden by the client UI until discovery. Deleting a user (`DELETE /api/users/:id`) transfers any trips/images/runs they own to the acting parent and preserves run choice/discovery history with `user_id` set NULL.
- **History**: all choice/discovery state lives on `run_*` tables; parent edits during a run
  create new `run_*` rows (`def` FK NULL) and never rewrite already-saved state.
- **Route cache**: `route_ver` increments per recompute; results served from `route_cache`
  (`cache_key`, `dist_m`, `dur_s` in meters/seconds); `frozen` is true unless the run is `active`.
- **Google**: `GOOGLE_ROUTES_API_KEY` and any Google request URLs are used server-side only —
  never returned by `/api/config` or embedded in client files.
