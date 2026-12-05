-- 0001_init.sql — Initial schema for Van Explorer

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  email TEXT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NULL,
  external_id TEXT NULL,
  role TEXT NOT NULL CHECK (role IN ('parent', 'child')),
  created_at TEXT NOT NULL
);

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE trips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE legs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE stops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  leg_id INTEGER NOT NULL REFERENCES legs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  city TEXT NULL,
  county TEXT NULL,
  state TEXT NULL,
  stop_type TEXT NULL,
  description TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE pois (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  leg_id INTEGER NULL REFERENCES legs(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  trivia TEXT NULL,
  unlock_radius_m INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE choice_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stop_id INTEGER NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  prompt_text TEXT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE choices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL REFERENCES choice_groups(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  value TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE time_references (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NULL REFERENCES trips(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  icon TEXT NOT NULL
);

CREATE TABLE images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner INTEGER NOT NULL REFERENCES users(id),
  stop_id INTEGER NULL REFERENCES stops(id) ON DELETE SET NULL,
  poi_id INTEGER NULL REFERENCES pois(id) ON DELETE SET NULL,
  choice_id INTEGER NULL REFERENCES choices(id) ON DELETE SET NULL,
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
     + CASE WHEN choice_id IS NOT NULL THEN 1 ELSE 0 END) <= 1
  )
);

-- Foreign key indexes
CREATE INDEX idx_sessions_user_id ON sessions(user_id);
CREATE INDEX idx_trips_owner ON trips(owner);
CREATE INDEX idx_legs_trip_id ON legs(trip_id);
CREATE INDEX idx_stops_leg_id ON stops(leg_id);
CREATE INDEX idx_pois_trip_id ON pois(trip_id);
CREATE INDEX idx_pois_leg_id ON pois(leg_id);
CREATE INDEX idx_choice_groups_stop_id ON choice_groups(stop_id);
CREATE INDEX idx_choices_group_id ON choices(group_id);
CREATE INDEX idx_time_references_trip_id ON time_references(trip_id);
CREATE INDEX idx_images_owner ON images(owner);
CREATE INDEX idx_images_stop_id ON images(stop_id);
CREATE INDEX idx_images_poi_id ON images(poi_id);
CREATE INDEX idx_images_choice_id ON images(choice_id);
