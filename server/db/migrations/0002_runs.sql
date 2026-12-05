-- 0002_runs.sql — Run (journey) tables, copied from definition at run start

CREATE TABLE trip_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'ended')),
  title TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT NULL,
  cur_leg_id INTEGER NULL REFERENCES run_legs(id) ON DELETE SET NULL,
  cur_stop_id INTEGER NULL REFERENCES run_stops(id) ON DELETE SET NULL,
  last_lat REAL NULL,
  last_lng REAL NULL,
  last_gps_at TEXT NULL,
  progress REAL NOT NULL,
  route_ver INTEGER NOT NULL,
  route_geom TEXT NULL,
  route_dist_m INTEGER NULL,
  route_dur_s INTEGER NULL,
  route_updated_at TEXT NULL
);

CREATE TABLE run_legs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES trip_runs(id) ON DELETE CASCADE,
  def_id INTEGER NULL REFERENCES legs(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE run_stops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  description TEXT NOT NULL,
  run_id INTEGER NOT NULL REFERENCES trip_runs(id) ON DELETE CASCADE,
  leg_id INTEGER NOT NULL REFERENCES run_legs(id) ON DELETE CASCADE,
  def_id INTEGER NULL REFERENCES stops(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  city TEXT NULL,
  county TEXT NULL,
  state TEXT NULL,
  stop_type TEXT NULL,
  image_id INTEGER NULL REFERENCES images(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('planned', 'active', 'completed', 'skipped'))
);

CREATE TABLE run_pois (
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
  status TEXT NOT NULL CHECK (status IN ('hidden', 'revealed', 'discovered'))
);

CREATE TABLE run_choice_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES trip_runs(id) ON DELETE CASCADE,
  stop_id INTEGER NOT NULL REFERENCES run_stops(id) ON DELETE CASCADE,
  def_id INTEGER NULL REFERENCES choice_groups(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  prompt_text TEXT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE run_choices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES trip_runs(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES run_choice_groups(id) ON DELETE CASCADE,
  def_id INTEGER NULL REFERENCES choices(id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  image_id INTEGER NULL REFERENCES images(id) ON DELETE SET NULL
);

CREATE TABLE run_choice_states (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES trip_runs(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL UNIQUE REFERENCES run_choice_groups(id) ON DELETE CASCADE,
  selected_choice_id INTEGER NULL REFERENCES run_choices(id) ON DELETE SET NULL,
  user_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('available', 'selected', 'responded')),
  selected_at TEXT NULL,
  responded_at TEXT NULL,
  response TEXT NULL,
  client_mutation_id TEXT NULL UNIQUE
);

CREATE TABLE run_discoveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES trip_runs(id) ON DELETE CASCADE,
  poi_id INTEGER NOT NULL REFERENCES run_pois(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  discovered_at TEXT NOT NULL,
  note TEXT NULL,
  client_mutation_id TEXT NULL UNIQUE,
  UNIQUE (run_id, poi_id)
);

CREATE TABLE route_cache (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cache_key TEXT NOT NULL UNIQUE,
  geom TEXT NOT NULL,
  dist_m INTEGER NOT NULL,
  dur_s INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

-- Foreign key indexes
CREATE INDEX idx_trip_runs_trip_id ON trip_runs(trip_id);
CREATE INDEX idx_trip_runs_user_id ON trip_runs(user_id);
CREATE INDEX idx_trip_runs_cur_leg_id ON trip_runs(cur_leg_id);
CREATE INDEX idx_trip_runs_cur_stop_id ON trip_runs(cur_stop_id);
CREATE INDEX idx_run_legs_run_id ON run_legs(run_id);
CREATE INDEX idx_run_legs_def_id ON run_legs(def_id);
CREATE INDEX idx_run_stops_run_id ON run_stops(run_id);
CREATE INDEX idx_run_stops_leg_id ON run_stops(leg_id);
CREATE INDEX idx_run_stops_def_id ON run_stops(def_id);
CREATE INDEX idx_run_stops_image_id ON run_stops(image_id);
CREATE INDEX idx_run_pois_run_id ON run_pois(run_id);
CREATE INDEX idx_run_pois_def_id ON run_pois(def_id);
CREATE INDEX idx_run_pois_leg_id ON run_pois(leg_id);
CREATE INDEX idx_run_pois_image_id ON run_pois(image_id);
CREATE INDEX idx_run_choice_groups_run_id ON run_choice_groups(run_id);
CREATE INDEX idx_run_choice_groups_stop_id ON run_choice_groups(stop_id);
CREATE INDEX idx_run_choice_groups_def_id ON run_choice_groups(def_id);
CREATE INDEX idx_run_choices_run_id ON run_choices(run_id);
CREATE INDEX idx_run_choices_group_id ON run_choices(group_id);
CREATE INDEX idx_run_choices_def_id ON run_choices(def_id);
CREATE INDEX idx_run_choices_image_id ON run_choices(image_id);
CREATE INDEX idx_run_choice_states_run_id ON run_choice_states(run_id);
CREATE INDEX idx_run_choice_states_selected_choice_id ON run_choice_states(selected_choice_id);
CREATE INDEX idx_run_choice_states_user_id ON run_choice_states(user_id);
CREATE INDEX idx_run_discoveries_run_id ON run_discoveries(run_id);
CREATE INDEX idx_run_discoveries_poi_id ON run_discoveries(poi_id);
CREATE INDEX idx_run_discoveries_user_id ON run_discoveries(user_id);
