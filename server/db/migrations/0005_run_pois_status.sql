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
