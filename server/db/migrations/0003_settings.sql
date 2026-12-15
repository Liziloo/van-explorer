-- 0003_settings.sql — Generic key/value app settings (e.g. the kid theme)

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
