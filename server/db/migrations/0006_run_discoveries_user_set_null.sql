-- 0006_run_discoveries_user_set_null.sql — allow deleting a user while keeping
-- discovery history (the discovery row and run_pois.status stay; attribution
-- becomes NULL, matching run_choice_states.user_id).

CREATE TABLE run_discoveries_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES trip_runs(id) ON DELETE CASCADE,
  poi_id INTEGER NOT NULL REFERENCES run_pois(id) ON DELETE CASCADE,
  user_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  discovered_at TEXT NOT NULL,
  note TEXT NULL,
  client_mutation_id TEXT NULL UNIQUE,
  UNIQUE (run_id, poi_id)
);
INSERT INTO run_discoveries_new (id, run_id, poi_id, user_id, discovered_at, note, client_mutation_id)
  SELECT id, run_id, poi_id, user_id, discovered_at, note, client_mutation_id FROM run_discoveries;
DROP TABLE run_discoveries;
ALTER TABLE run_discoveries_new RENAME TO run_discoveries;
CREATE INDEX idx_run_discoveries_run_id ON run_discoveries(run_id);
CREATE INDEX idx_run_discoveries_poi_id ON run_discoveries(poi_id);
CREATE INDEX idx_run_discoveries_user_id ON run_discoveries(user_id);
