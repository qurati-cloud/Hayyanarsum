-- Hayyanarsum D1 schema. Times are Unix milliseconds.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  profession TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  office TEXT NOT NULL DEFAULT '',
  pass TEXT NOT NULL,
  recovery TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  status TEXT NOT NULL DEFAULT 'active',
  created INTEGER NOT NULL,
  last_seen INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  downloaded INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS projects_user ON projects(user_id, updated);
CREATE TABLE IF NOT EXISTS versions (
  project_id TEXT NOT NULL,
  saved INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (project_id, saved)
);
CREATE TABLE IF NOT EXISTS events (
  day TEXT NOT NULL,
  at INTEGER NOT NULL,
  type TEXT NOT NULL,
  device TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  browser TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS events_day ON events(day, type);
CREATE INDEX IF NOT EXISTS events_type ON events(type, device);
CREATE TABLE IF NOT EXISTS audit (
  at INTEGER NOT NULL,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hits (key TEXT PRIMARY KEY, n INTEGER NOT NULL, reset INTEGER NOT NULL);
INSERT OR IGNORE INTO settings VALUES ('announcement', '');
INSERT OR IGNORE INTO settings VALUES ('ai_enabled', '1');
INSERT OR IGNORE INTO settings VALUES ('ai_user_daily', '10');
INSERT OR IGNORE INTO settings VALUES ('ai_global_daily', '60');
INSERT OR IGNORE INTO settings VALUES ('retention_days', '30');
INSERT OR IGNORE INTO settings VALUES ('max_projects', '50');
INSERT OR IGNORE INTO settings VALUES ('signups_open', '1');
