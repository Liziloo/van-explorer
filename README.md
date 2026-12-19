# Van Explorer

[![Tests](https://github.com/Liziloo/van-explorer/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/Liziloo/van-explorer/actions/workflows/test.yml)

Van Explorer is a child-facing trip exploration interface designed for family road trips. Built using HTML, CSS, vanilla JavaScript, and Leaflet, it transforms long car rides into interactive journeys. By rendering the full route, tracking real-time vehicle progress, and offering interactive points of interest (POIs), Van Explorer gives children geographic context, age-appropriate insights, and familiar time comparisons to answer "Are we there yet?" before it gets asked.

Adults plan the trip using their preferred planning tools and load the route data into Van Explorer. The application then presents a safe, curiosity-driven dashboard for young passengers.

V2 adds a server (`server/`, Node.js + Express) backed by a single-file SQLite database (`better-sqlite3`). Trips, stops, POIs, choices, images, and active trip-run state are now stored in the database and served through a single-origin API instead of static JSON files. Parents create and edit trips through the parent interface (`src/parent/`); children use the read/explore interface and can submit choices and discoveries, which are persisted server-side. Parent-only definition mutations are enforced server-side — hiding UI controls is not the enforcement mechanism. This is a single-family, trusted-homelab deployment: any authenticated member of the family may read trips, the active run, and its images; hidden POI names/details are hidden only in the UI until discovered. See `docs/architecture.md`, `docs/spec-api.md`, and `docs/spec-db.md` for the full design.

## Quick Start (Docker)

```bash
git clone https://github.com/Liziloo/van-explorer.git
cd van-explorer
cp .env.example .env    # optional: set GOOGLE_ROUTES_API_KEY, GEOCODE_USER_AGENT, PUID/PGID
docker compose up -d
```

Open `http://localhost:3000` — on a fresh install the app shows a first-run setup screen; create the first parent account there (no CLI needed). Then create a trip in the parent workspace — or load the included example (using the username you chose):

```bash
docker compose exec van-explorer npm run import:v1 -- --file data/sample-trip.json --username parent
```

To skip the setup screen in a headless/Docker deployment, set `INIT_PARENT_USERNAME` and `INIT_PARENT_PASSWORD` in `.env` before the first start (see [Docker / Homelab Deployment](#docker--homelab-deployment)).

The compose file pulls the published multi-arch image (`ghcr.io/liziloo/van-explorer`). For a homelab server, HTTPS, reverse proxies, and proxy authentication, see [Docker / Homelab Deployment](#docker--homelab-deployment).

> **HTTPS matters for real trips:** browsers only expose GPS — and the offline service worker / PWA install — on `https://` origins or `http://localhost`. On a phone hitting a plain-HTTP LAN address, GPS is unavailable; put the app behind HTTPS (reverse proxy with a real certificate, or e.g. Tailscale Serve) or use the manual Demo Mode for a simulated drive. Demo Mode is entered manually only and never writes discoveries to the server.

> **Getting devices ready for a trip:** see [`docs/device-setup.md`](docs/device-setup.md) for per-device steps (iPad/Safari, Kindle Fire/Silk, Android/Chrome), the pre-drive smoke test, shared GPS from a parent phone (OwnTracks), and what the on-screen GPS/offline messages mean. Planned upgrades and improvements are tracked in [`docs/upgrade-backlog.md`](docs/upgrade-backlog.md).

## Key Features

- **Interactive Trip Map:** Powered by Leaflet, displaying the entire trip route, completed segments, current location via browser GPS, major destinations, and discovery markers.
- **Persistent Progress Display:** Shows distance traveled, time remaining, upcoming stop info, current city/county/state, and child-friendly time metrics (e.g., _57 minutes ≈ 2 Bluey episodes_).
- **Child-Friendly Time Metrics:** Configurable conversion dictionary that translates raw duration into familiar units (e.g., movies, show episodes). In V2 these are time references stored in the database (per-trip or shared), edited by parents, and served via `/api/time-references`.
- **Layered Points of Interest:** Differentiated markers for major planned stops, optional visits, roadside curiosities, historic sites, and family milestones.
- **Rich Location Cards:** Modal displays presenting age-appropriate descriptions, trivia, photos, and parent-configured choice selections (e.g., picking between pre-approved dinner options).
- **Gamified Discoveries:** Passive progress tracking and exploration rewards for unlocking POIs and reaching trip milestones.
- **Child-Safe Boundary:** Read-only exploration interface preventing accidental alteration of route data, settings, or external web browsing. Server-side, a `child` role can never mutate trip definitions; only `parent` accounts can (see Authentication below).
- **Route-Based Dead Reckoning:** During temporary GPS outages, the app continues moving the van marker along the road geometry using an estimated speed derived from recent GPS fixes.
- **GPS Tolerance:** Configurable `timeout` and `maximumAge` values allow the app to work reliably on devices with lower‑accuracy location sources (iPads, laptops using Wi‑Fi positioning).
- **Shared GPS (parent phone / OwnTracks):** One parent phone's GPS can drive every child device. A parent enables **Shared GPS** in the live-run panel; the phone's position then comes either from a parent device in Child View (in-app beacon) or from **OwnTracks HTTP mode** posting to a parent-managed webhook URL (`/api/hooks/owntracks/<token>`). Follower devices poll a lightweight position endpoint every 5 s and fall back to their own GPS if no fresh shared fix exists. See [`docs/device-setup.md`](docs/device-setup.md) §5; behind an auth proxy (Authelia/Authentik) add a bypass rule for `/api/hooks/*`.
- **Persistent Trip Runs:** Starting a trip copies its definition into run state (current leg/stop, progress, choices, discoveries, route), so a run can be recovered after a refresh or interruption, and mid-trip parent edits do not rewrite the saved trip or already-recorded child choices.
- **Server-Side Routing:** Route geometry is fetched by a server-side route service (Google Routes API when `GOOGLE_ROUTES_API_KEY` is set). The API key and Google routing URLs never appear in client files or `/api/config`.

## Tech Stack

- **HTML5:** Semantic layout and overlay markup.
- **CSS3:** Custom styles, responsive overlays, card components, and map UI custom properties.
- **JavaScript (ES6+ Vanilla):** Application logic, geolocation integration, data parsing, and state management without external framework dependencies.
- **Leaflet.js:** Lightweight interactive mapping engine.
- **Node.js + Express 5:** Single-origin server serving the static client plus the `/api/*` JSON API (`server/app.js`, `server/routes/`), with `helmet` security headers.
- **SQLite via better-sqlite3:** Single-file database (`DB_PATH`, default `./data/app.db`) created/migrated automatically on server startup from `server/db/migrations/`.
- **Local image storage:** Uploaded images live in `UPLOAD_DIR` (default `./data/uploads`), are resized/thumbnailled with `sharp`, and are served through authenticated `/api/images/:id` routes.

## Getting Started

### Prerequisites

- Node.js 24 (matches `Dockerfile` and `.devcontainer/`) and npm, _or_ Docker with the Compose plugin.
- A modern web browser (Chrome, Firefox, Safari, Edge) with Geolocation permissions enabled.
- Optional: a Google Routes API key for server-side route geometry (see Configuration). Without it, the server still runs; route refreshes simply cannot use Google.

### Local Installation

1. Clone the repository and install dependencies:

   ```bash
   git clone https://github.com/Liziloo/van-explorer.git
   cd van-explorer
   npm install
   ```

2. Create your local environment file (never commit a real `.env`):

   ```bash
   cp .env.example .env
   ```

   No signing secret is required: sessions are opaque tokens stored in the database (`sessions` table), and the `van_session` cookie carries a `Max-Age` of about 7 days, so sessions survive restarts automatically. See the Configuration table below for every variable.

3. (Optional) Import an existing V1 trip JSON file — or skip this and create a trip from scratch in the parent workspace (**Create New Trip**):

   ```bash
   npm run import:v1 -- --file data/sample-trip.json --username parent
   ```

   The importer needs an existing user to own the trip. If you import before first run, create that parent account first with `npm run create-user` (or set `INIT_PARENT_USERNAME`/`INIT_PARENT_PASSWORD`). See [Importing a V1 trip](#importing-a-v1-trip-npm-run-importv1).

4. Start the server:

   ```bash
   npm run dev:server   # node --watch server/index.js (development)
   # or: npm start      # node server/index.js
   ```

   On startup the server opens the SQLite database, runs migrations, and listens on `PORT` (default `3000`).

5. Open `http://localhost:3000`. On a fresh install the app shows a first-run setup screen: create the first parent account there (no CLI needed). After that you land in the Parent Manager and can create/start a trip run; add child or additional parent accounts from **Manage Users** (`#/parent/users`).

> Headless/Docker alternative: set `INIT_PARENT_USERNAME` and `INIT_PARENT_PASSWORD` (see Docker below) or run `npm run create-user`; the setup screen only appears while no accounts exist. Prefer creating the first account on localhost/LAN before exposing the app to an untrusted network.

> Note: Geolocation requires a secure context. Browsers expose GPS on `http://localhost` and on HTTPS origins, but generally not on plain-HTTP LAN addresses — use the Docker/homelab HTTPS setup below or the manual Demo Mode when testing over plain HTTP. Demo Mode is entered manually only (it is never enabled automatically on GPS loss). On GPS loss, the app keeps the last known position, dead-reckons with a recent speed for at most 300 s, and otherwise shows "Waiting for GPS".

### Configuration (`.env`)

Copy `.env.example` to `.env` and adjust locally. Defaults are in `server/config.js`; the Docker-only variables at the end of the table are read by `docker-entrypoint.sh` and `server/scripts/create_user.js`, not the server.

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | Server port | `3000` |
| `NODE_ENV` | `development` \| `production` | `development` |
| `DB_PATH` | SQLite database file, relative to project root | `./data/app.db` |
| `UPLOAD_DIR` | Local image upload directory, relative to project root | `./data/uploads` |
| `AUTH_MODE` | `local` \| `proxy` \| `both` (see proxy section below). In proxy mode, identity headers from both Authelia (`Remote-User`/`Remote-Groups`) and Authentik (`X-authentik-username`/`X-authentik-groups`) are accepted | `local` |
| `TRUSTED_PROXY_IPS` | Comma-separated IPs allowed to assert proxy identity headers (`Remote-*` or `X-authentik-*`) | `127.0.0.1` |
| `GOOGLE_ROUTES_API_KEY` | Google Routes API key — **server-side only**; never put it in client files or rely on `/api/config` to expose it | _unset_ |
| `PHOTON_URL` | Photon type-ahead suggestions base URL — point at a self-hosted Photon instance for heavier use | `https://photon.komoot.io/api` |
| `TILE_URL` | OSM-compatible map tile URL template | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` |
| `GEOCODE_USER_AGENT` | Upstream geocoder `User-Agent` header (Nominatim policy requires a contact URL/email here) | `VanExplorer/2.0 (self-hosted road-trip app)` |
| `PUID` / `PGID` | Docker only: numeric user/group that owns `/app/data` after the entrypoint drops root; must not be `0` | `1000` / `1000` |
| `INIT_PARENT_USERNAME` | Docker/CI only: username of the parent created at first container start (or passed to `import:v1`); no account is created when unset | _unset_ |
| `INIT_PARENT_PASSWORD` | Docker/CI only: password for that bootstrap parent — remove it from `.env` after the first start | _unset_ |
| `INIT_PARENT_DISPLAY_NAME` | Display name for the bootstrap parent | bootstrap username |

### Address Search, Geocoding, and Map Tiles

**Address search:** The parent map picker and the live-run "Add Unplanned Stop" panel show type-ahead suggestions via `GET /api/geocode/suggest`. Suggestions are fetched server-side from Photon (debounced in the client, minimum 3 characters, cached, and in-flight requests aborted when the query changes). Explicit Search/Enter still uses Nominatim via `GET /api/geocode`. The public Photon demo server is intended for occasional fair use — for heavier use, self-host Photon and point `PHOTON_URL` at it. Set `GEOCODE_USER_AGENT` to a value containing your contact (URL or email) as required by the Nominatim usage policy.

**OSM tiles:** The map uses the canonical `https://tile.openstreetmap.org/{z}/{x}/{y}.png` tiles (configurable via `TILE_URL`), shows the visible "© OpenStreetMap contributors" attribution, and complies with the OSM tile usage policy: tiles are not precached or downloaded for offline use (only the app shell and viewed images are cached), there is no bulk or prefetch downloading, browser HTTP caching headers are respected, and a valid `Referer` is sent (`strict-origin-when-cross-origin`).

### Creating users (`npm run create-user`)

```bash
# Parent (default role) with a display name:
npm run create-user -- --username parent --password 's3cret' --role parent --display-name "Parent"

# Child account:
npm run create-user -- --username kid --password 's3cret' --role child --display-name "Kid"

# Or via environment variables (useful in CI / container entrypoints):
INIT_PARENT_USERNAME=parent INIT_PARENT_PASSWORD='s3cret' npm run create-user
```

- Flags: `--username`, `--password` (required), `--role parent|child` (default `parent`), `--display-name` (defaults to the username), `--email`, `--external-id`.
- The script (`server/scripts/create_user.js`) hashes the password server-side and never logs the plaintext. It refuses to create a duplicate username (exit `1`); missing/invalid arguments exit `2`.
- On a fresh install, the first parent account is created in the browser via the first-run setup screen (`POST /api/auth/setup`, offered only while no users exist). Afterwards, parents can add child or additional parent accounts from the **Manage Users** screen in the Parent Manager (`#/parent/users`, backed by `GET /api/users` + `POST /api/users`, parent-only). There is no public registration endpoint; the CLI remains useful for headless installs and recovery.
- Deleting an account from **Manage Users** (`DELETE /api/users/:id`) revokes its sessions, transfers any trips, images, and runs it owns to the parent performing the delete, and keeps its choices/discoveries in run history (unattributed). You cannot delete your own account.

### Importing a V1 trip (`npm run import:v1`)

```bash
npm run import:v1 -- --file path/to/trip.json --username parent
# Optional child-friendly time references, e.g. Bluey/total durations in seconds:
npm run import:v1 -- --file path/to/trip.json --username parent --time-metrics 'Bluey=480|movie=7020'
```

- `--file` (or `TRIP_FILE`) and `--username` (or `INIT_PARENT_USERNAME`) are required. The username must already exist (create it with `npm run create-user` first); it becomes the trip owner.
- The importer (`server/scripts/import_v1_trip.js`) validates the V1 payload (`trip`/`legs`/`stops`/`pois`/`timeReferences`, or top-level `legs`/`stops`/`pois`) and inserts trip, legs, stops, POIs, choice groups/choices, and time references in a single transaction — a failed import leaves no partial trip. POI unlock radii default to 3000 m (15000 m for `major`/`highway_visible` POIs), and `durationSeconds` values are converted to whole minutes.
- A runnable example payload is included at `data/sample-trip.json`.

### Docker / Homelab Deployment

The primary deployment is a homelab/container host, with the database and uploads persisted on the host under `./data`. The image (`Dockerfile`, `node:24-slim`) installs production dependencies only, copies an explicit runtime allowlist (`index.html`, `service-worker.js`, `server/`, `src/`, `styles/`, `shared/` — so `.env`, `.git`, and local data never enter the image; `.dockerignore` also keeps them out of the build context) and stamps a production service-worker cache name (`npm run build`). The container starts as root only so `docker-entrypoint.sh` can `chown` `/app/data` to `PUID:PGID` (default `1000:1000`, the image's `node` user) and then drops privileges with `setpriv` before running the server as that non-root user.

```bash
cp .env.example .env
# Edit .env: GOOGLE_ROUTES_API_KEY if you want Google route geometry, and
# optionally PHOTON_URL / GEOCODE_USER_AGENT / TILE_URL / PUID / PGID.
# Optional: set INIT_PARENT_USERNAME and INIT_PARENT_PASSWORD for first start.
mkdir -p data/uploads
docker compose up -d
# To build from source instead of pulling the published image, replace the
# `image:` line in docker-compose.yml with `build: .` and run:
#   docker compose up -d --build
docker compose logs -f van-explorer
# Then open http://localhost:3000 and create the first parent in the setup screen,
# OR skip that step by setting INIT_PARENT_USERNAME/INIT_PARENT_PASSWORD in .env
# (or run: docker compose exec van-explorer npm run create-user -- --username parent --password 's3cret' --role parent)
docker compose exec van-explorer npm run import:v1 -- --file data/sample-trip.json --username parent
curl http://localhost:3000/api/health
```

- `docker-compose.yml` loads `.env` (`env_file`), forces `NODE_ENV=production` and pins `PORT=3000` (matching the published port and healthcheck), maps `3000:3000`, bind-mounts `./data` to `/app/data` (matching the `DB_PATH`/`UPLOAD_DIR` defaults) so the SQLite file and uploaded images survive container rebuilds, sets `restart: unless-stopped`, and health-checks `GET /api/health` (public; returns 200 only when the database answers).
- The host `./data` directory is bind-mounted over the image's data directory. On startup the entrypoint runs `chown -R` on `/app/data` to `PUID:PGID` (default `1000:1000`; set `PUID`/`PGID` in `.env`, e.g. to your host user's `id -u`/`id -g`, if different). If the container is started with an explicit non-root `user:`, the chown step is skipped and the host directory must already be writable by that UID/GID.
- First-run parent account: either open the app in a browser and use the setup screen, or set `INIT_PARENT_USERNAME` and `INIT_PARENT_PASSWORD` in `.env` — the entrypoint creates that parent on startup and ignores it if the user already exists — or run the `create-user` command above. Remove the `INIT_PARENT_*` lines from `.env` once the account exists.
- Put the container behind your homelab reverse proxy / TLS terminator (and, for proxy auth, an Authelia/Authentik forward-auth layer — next section). Van Explorer itself does not require WireGuard or any van-specific hardware; reachability is entirely up to your network.
- Back up the database on the **host** (the slim image has no `sqlite3` CLI):

  ```bash
  ./server/scripts/backup_db.sh                       # writes ./data/backup-YYYYMMDD-HHMMSS.db
  DB_PATH=./data/app.db OUT_FILE=/path/to/backup.db ./server/scripts/backup_db.sh
  ```

  Back up `./data` (database + `uploads/`) together.

### Authentication: local, proxy (`AUTH_MODE=proxy`), and both

Authentication establishes identity; parent-only definition mutations are enforced server-side (`server/middleware/auth.js`, `requireAuth` / `requireParent`). This is a single-family, trusted-homelab deployment: any authenticated member of the family may read trips, the active run, and its images; hidden POI names/details are hidden only in the UI until discovered. A child can read the active run, view its images, and submit run state/choices/discoveries, but can never mutate trip definitions.

- **`AUTH_MODE=local` (default):** Username/password only. `POST /api/auth/login` sets an `HttpOnly`, `SameSite=Lax` `van_session` cookie (Bearer tokens are also accepted). The first parent is created in the first-run setup screen (`POST /api/auth/setup`, offered only when no users exist); additional accounts are created by a parent in **Manage Users** (`POST /api/users`) or with `npm run create-user`.
- **`AUTH_MODE=proxy`:** Identity comes from a trusted reverse proxy / forward-auth layer (e.g. Authelia `forwardAuth` or an Authentik proxy provider) instead of passwords:
  1. Configure the proxy to authenticate the user, protect this app's routes, and forward identity headers to Van Explorer:
     - **Authelia** (`forwardAuth`): **`Remote-User`** (required) and **`Remote-Groups`** (optional).
     - **Authentik** (proxy provider): **`X-authentik-username`** (required) and **`X-authentik-groups`** (optional).

     Both header sets are recognized; `Remote-*` takes precedence when both are present and the server trusts them only from a trusted proxy IP.
  2. Set `AUTH_MODE=proxy` and list the proxy's IP(s) in `TRUSTED_PROXY_IPS` (comma-separated; default `127.0.0.1`). **Only list proxies you control.** If the proxy runs in another container or on another host, use the source IP the proxy connects from (e.g. the Docker bridge/gateway address as seen by the app container), not the end user's IP.
  3. The server trusts identity headers **only when the direct TCP peer IP** (`req.socket.remoteAddress`, with any `::ffff:` prefix stripped) is in `TRUSTED_PROXY_IPS` — `X-Forwarded-For` is never used to decide trust. With `AUTH_MODE=proxy|both`, those IPs are also handed to Express as `trust proxy` so `req.ip` reflects the real client.
  4. Role mapping: if the groups header (`Remote-Groups` or `X-authentik-groups`) mentions `parent`, `parents`, or `admin` (case-insensitive substring), the user is a `parent`; otherwise a `child`.
  5. First-sight provisioning: an existing local account with the same username is linked (`external_id` set) and its role is synced from the groups header on every request. If the username is already linked to another external id, a `<name>@proxy` shadow user is created instead (with a numeric suffix if needed). Shadow users have `password_hash = NULL` and cannot use local login.
- **`AUTH_MODE=both`:** Either source is accepted — a valid local session (cookie or `Authorization: Bearer`) is tried first, and an invalid/absent one falls through to trusted-proxy headers.

Security requirements for proxy mode:

- The app port must **not** be directly reachable by end users, bypassing the proxy; otherwise anyone could forge identity headers. For `AUTH_MODE=proxy|both`, publish the app port only to localhost or a proxy-only Docker network (e.g. `127.0.0.1:3000:3000` instead of `3000:3000`), and have the proxy strip any inbound `Remote-*` and `X-authentik-*` headers from clients before setting its own.
- Never add client/user IPs to `TRUSTED_PROXY_IPS` — every IP listed there can impersonate any user by sending headers.

Example `.env` snippets:

```ini
# Behind Authelia/Authentik on the same host (proxy terminates TLS and forward-auths):
AUTH_MODE=proxy
TRUSTED_PROXY_IPS=127.0.0.1

# Same, plus local accounts as a fallback (e.g. break-glass parent login):
AUTH_MODE=both
TRUSTED_PROXY_IPS=127.0.0.1,172.18.0.1
```

### Tests

```bash
npm test            # full suite (data_loader + tests/server + tests/shared + tests/client)
npm run test:server # server tests only
npm run build       # stamp the production service-worker cache name
```

## Project Structure

```plaintext
van-explorer/
├── index.html                 # App shell (child map + parent workspace, auth overlay)
├── service-worker.js        # Offline app-shell caching (build-stamped in production)
├── styles/                  # main.css (child UI), parent.css (parent workspace)
├── shared/                  # Served to the client (static allowlist) and shared by tests
│   └── geo_utils.js         # Haversine / geo helpers shared by client and tests
├── src/                     # Vanilla ES6+ browser client (no framework)
│   ├── main.js              # Child trip view: location handling, progress, dead reckoning glue
│   ├── app_bootstrap.js   # Entry point, auth bootstrap
│   ├── auth/auth_ui.js    # Login overlay / role bar
│   ├── parent/            # Parent editors: trip_list, trip_editor, leg/stop/poi editors,
│   │                            #   choice_editor, time_ref_editor, image_picker, map_picker, live_run_panel,
│   │                            #   address_search, theme_editor
│   ├── model/Constants.js # Shared constants
│   ├── services/          # api_client, location_service, map_service, map_config, geographic_service,
│   │                            #   route_service (client side), time_engine, discovery_service,
│   │                            #   deviation_detector, run_adapter, run_sync, sync_service, offline_store,
│   │                            #   theme_client
│   └── ui/location_card.js
├── server/                  # Express + better-sqlite3 server (single origin)
│   ├── index.js           # Entry point: open DB, migrate, listen
│   ├── app.js             # createApp(): security/parsers, /api/health, /api/config, static allowlist
│   ├── config.js          # Environment configuration (see .env table above)
│   ├── middleware/auth.js # authenticateRequest / requireAuth / requireParent (local + proxy)
│   ├── routes/            # auth_routes, trip_routes, trip_content_routes, run_routes, image_routes, theme_routes
│   ├── services/          # auth_service, route_service (Google, server-side), geocode_service,
│   │                            #   image_service, choice_service, theme_service, trip_validation
│   ├── repositories/      # user/trip/trip_content/run/run_state/image repositories
│   ├── db/                # connection, migrate, migrations/0001_init.sql, 0002_runs.sql,
│   │                            #   0003_settings.sql, 0004_images_exact_target.sql, 0005_run_pois_status.sql
│   └── scripts/           # create_user.js, import_v1_trip.js, stamp_sw.js, backup_db.sh
├── data/                    # Local persistent data (git-ignored DB/uploads): app.db, uploads/, sample-trip.json
├── docs/                    # architecture.md, spec-api.md, spec-db.md, build-plan.md,
│   │                            #   phase12-verification.md, device-setup.md, upgrade-backlog.md
├── tests/                   # node --test suites: server/, client/, shared/, plus legacy root tests
├── Dockerfile / docker-compose.yml / docker-entrypoint.sh / .dockerignore
├── .env.example             # Copy to .env; never commit a real .env
├── .gitignore
├── LICENSE
└── README.md
```

The server serves only an explicit static allowlist (`/`, `/src`, `/shared`, `/styles`, `/service-worker.js`) — `server/`, `data/`, `.env`, and `package.json` are never exposed.

## Data Architecture

V2 replaces V1 static JSON files with the SQLite database. There is no `data/time-metrics.json` anymore:

- **Trip definitions** (reusable, parent-editable): `trips` → `legs` → `stops` → `choice_groups` → `choices`, plus `pois`, `time_references`, and `images`.
- **Trip runs** (one journey using a definition): `trip_runs` and `run_*` snapshot tables hold current leg/stop, progress, last GPS position, choice states, discoveries, and route state. Child choices/discoveries live only on `run_*` rows, so editing a definition mid-run never rewrites recorded history.
- **Accounts**: `users` (`role` = `parent`|`child`, optional `password_hash`/`external_id`) and `sessions`.
- **Images**: files in `UPLOAD_DIR`, rows in `images`, served via authenticated `/api/images/:id` (plus `/meta` and `/thumb`). Each image targets exactly one of `stop`, `poi`, or `choice`; deleting a trip removes its image rows and files.

Child-friendly time metrics are now database rows, exposed as:

```json
{
  "time_references": [
    { "name": "Bluey episodes", "minutes": 8 },
    { "name": "Disney Cars movies", "minutes": 117 },
    { "name": "soccer games", "minutes": 60 }
  ]
}
```

Parents manage them from the parent interface (`time_ref_editor.js`) or the API; `npm run import:v1 -- --time-metrics ...` can seed them from a V1 metrics map.

## Architecture Overview

### Location Tracking

The app supports two location modes:

- **Mock/Demo Mode** (`startTracking`): Simulates movement along the route using interpolated points. Sends location objects with `index` and `totalPoints` for progress calculation.
- **Real GPS Mode** (`startRealTracking`): Uses the browser's Geolocation API with `enableHighAccuracy: true`, `timeout: 10000`, and `maximumAge: 30000`. Sends `latitude`, `longitude`, `accuracy`, and `timestamp`.

**GPS tolerance (V2 details):** `timeout: 10000` and `maximumAge: 30000` keep fixes flowing from slow/coarse sources (iPads, Wi‑Fi positioning). On top of that, `startRealTracking` accepts fixes with accuracy up to 10000 m and drops fixes older than 120 s (`maxStaleMs`), so a stale cached position is never treated as current; every accepted fix is stored as the last-known position for dead reckoning.

### Progress Calculation

- **Distance-based metrics**: Overall progress, ribbon milestones, and leg boundaries are measured by cumulative distance along the route geometry (`src/services/route_progress.js`), not raw point counts, so uneven geometry density does not skew leg boundaries.
- **Demo Mode**: Always starts at the beginning of the trip (route origin) and runs the whole route without a dead-reckoning duration cap; progress is distance-based.
- **Real GPS mode**: Progress is determined by finding the closest point in the pre‑fetched route geometry (`routePoints`) using a Haversine distance scan. A fix more than 5 km off the route still moves the van marker but never changes progress/leg or syncs run state; leg changes only advance one leg at a time and never move backwards.
- **Dead reckoning**: Advances along the route by distance (cumulative distances) rather than point index.

### Dead Reckoning

When a transient GPS error (code 2 or 3) occurs and a speed estimate is available, the app starts a 2‑second interval that:

1. Calculates elapsed time since the last valid GPS fix.
2. Multiplies elapsed time by the estimated speed (rolling exponential moving average) to get a distance.
3. Advances the van's position along the route geometry by that distance.
4. Generates a synthetic location object with a `routeIndex` property, which is fed through the same `handleLocationUpdate` path as real GPS fixes.

Dead reckoning stops automatically when a new valid GPS fix arrives.

(Implementation notes: the speed estimate is an exponential moving average, alpha 0.3, updated from successive GPS fixes snapped to the route; dead reckoning in `src/main.js` requires that estimate plus route cumulative distances, otherwise the app falls back to mock tracking, and permission-denied errors (code 1) show the GPS error overlay instead. The reusable mock/dead-reckoning driver in `src/services/location_service.js` additionally bounds itself (`maxDurationMs`, default 300000 ms) and reconciles back to the real fix via `reconcileWithGpsFix` when GPS returns.)

### Geographic Context

`getGeographicContext()` uses the van's actual GPS coordinates (or dead‑reckoned position) to find the nearest stop in the trip data using a simple squared‑distance comparison. This ensures the dashboard displays the correct town/county/state regardless of which leg the van is on.

### Routing

The browser never calls Google directly. The client asks the server (`POST /api/runs/:id/route`), the server-side route service calls Google Routes with `GOOGLE_ROUTES_API_KEY`, caches the result in `route_cache`, and returns geometry/distance/duration. If routing is unavailable, the most recent cached route stays in use (`frozen: true`) instead of breaking the trip display.

**Trip starting point:** a trip's route — and Demo Mode — begins at the **first stop of the first leg**. Add your starting location (for example, Home) as that stop and move it to the top of the first leg; otherwise the trip (and Demo Mode) will start at whatever stop is listed first (for example, the first overnight lodge). The trip editor and live-run panel flag the first stop as the starting point and warn when it is an overnight stop.

## Non-Goals

- **No Automated Route Planning:** Van Explorer does not generate directions or replace standard turn-by-turn adult navigation systems (e.g., Google Maps or Apple Maps).
- **No Dynamic Web Scraping:** The app does not query external commercial APIs for hotels, restaurants, or live traffic updates.
- **No Unrestricted Browsing:** External links and embedded web browsers are explicitly excluded to maintain a safe environment.

## License

Distributed under the MIT License. See `LICENSE` for more information.
