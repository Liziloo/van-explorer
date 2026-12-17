DELETE FROM images WHERE stop_id IS NULL AND poi_id IS NULL AND choice_id IS NULL;

CREATE TABLE images_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner INTEGER NOT NULL REFERENCES users(id),
  stop_id INTEGER NULL REFERENCES stops(id) ON DELETE CASCADE,
  poi_id INTEGER NULL REFERENCES pois(id) ON DELETE CASCADE,
  choice_id INTEGER NULL REFERENCES choices(id) ON DELETE CASCADE,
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
     + CASE WHEN choice_id IS NOT NULL THEN 1 ELSE 0 END) = 1
  )
);
INSERT INTO images_new (id, owner, stop_id, poi_id, choice_id, file, web, thumb, ext_url, content_type, width, height, created_at)
  SELECT id, owner, stop_id, poi_id, choice_id, file, web, thumb, ext_url, content_type, width, height, created_at FROM images;
DROP TABLE images;
ALTER TABLE images_new RENAME TO images;
CREATE INDEX idx_images_owner ON images(owner);
CREATE INDEX idx_images_stop_id ON images(stop_id);
CREATE INDEX idx_images_poi_id ON images(poi_id);
CREATE INDEX idx_images_choice_id ON images(choice_id);
