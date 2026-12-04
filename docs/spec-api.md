# API Specification

## Environment Variables
| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | 3000 |
| `NODE_ENV` | Environment (development, production) | development |
| `DB_PATH` | Path to SQLite database file | ./db/app.db |
| `UPLOAD_DIR` | Directory for local image storage | ./uploads |
| `SESSION_SECRET` | Secret key for session signing | Use a secure random string |
| `AUTH_MODE` | Auth type (local, oauth) | local |
| `TRUSTED_PROXY_IPS` | List of trusted proxy IP addresses | 127.0.0.1 |
| `GOOGLE_ROUTES_API_KEY` | Key for Google Maps Routing API | |

## REST API Reference

| Method | Path | Auth | Request Fields | Response Fields |
|--------|------|------|----------------|-----------------|
| POST | `/api/auth/register` | public | username, email, password, name | user_id, success |
| POST | `/api/auth/login` | public | username, password | token, user_id |
| GET | `/api/trips` | auth | (filter params) | list of trips |
| GET | `/api/trips/:id` | auth | | trip details |
| POST | `/api/trips` | auth | name, desc, sort_order | created_trip_id |
| GET | `/api/images` | auth | (filter params) | list of images |
| POST | `/api/images` | auth | image data / urls, refs | image_id |
| GET | `/api/runs` | auth | (filter params) | list of runs |
| GET | `/api/runs/:id` | auth | | run details + state |
| POST | `/api/runs` | auth | title, route_params | run_id |
| PATCH | `/api/runs/:id/update` | auth | status, progress, etc. | updated_run |
| GET | `/api/discoveries` | auth | (filter params) | list of discoveries |
| POST | `/api/discoveries` | auth | run_id, poi_id, note | success |
| GET | `/api/choices` | auth | filter by state/run | choice details |
| POST | `/api/choices` | auth | selection data | updated_state |
| GET | `/api/routing` | auth | route_key / context | distance, duration, geom |

## Data Mapping Notes
- **Nested Entities**: Trip sub-entities (legs, stops, pois) are often retrieved via the main trip/run endpoints to minimize requests.
- **Run State**: `run_choice_states` and `run_discoveries` are fetched during active sessions.
- **Routing**: Cached results from `route_cache` are served by the routing service.
