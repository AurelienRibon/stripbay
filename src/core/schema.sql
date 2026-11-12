-- Opened with: PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;
-- Timestamps are ISO 8601 UTC strings. Lists (paths, tags) are JSON arrays.
-- The current schema, for new databases. Existing ones are brought to it by the upgrades in db.ts.

CREATE TABLE IF NOT EXISTS apps (
  key         TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  prefix      TEXT NOT NULL UNIQUE,
  color       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  paths       TEXT NOT NULL DEFAULT '[]',
  next_seq    INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  private     INTEGER NOT NULL DEFAULT 0  -- 1: left out of the web UI while it hides private apps
);

CREATE TABLE IF NOT EXISTS tickets (
  id         TEXT PRIMARY KEY,
  app        TEXT NOT NULL REFERENCES apps(key),
  seq        INTEGER NOT NULL,
  type       TEXT NOT NULL,
  status     TEXT NOT NULL,
  priority   TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  tags       TEXT NOT NULL DEFAULT '[]',
  branch     TEXT,
  pr_url     TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at  TEXT,
  claimed_session TEXT,      -- agent session that claimed the ticket, while it is in doing
  UNIQUE (app, seq)
);
CREATE INDEX IF NOT EXISTS tickets_app_status ON tickets(app, status);

CREATE TABLE IF NOT EXISTS events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id  TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  author     TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  session_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_ticket ON events(ticket_id, id);

CREATE TABLE IF NOT EXISTS artifacts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id   INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  ticket_id  TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  name       TEXT NOT NULL,
  caption    TEXT NOT NULL DEFAULT '',
  file       TEXT,           -- file name inside <home>/artifacts/<ticket_id>/, NULL for links
  link       TEXT,           -- external URL, NULL for stored files
  mime       TEXT,
  size       INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS artifacts_event ON artifacts(event_id);

CREATE TABLE IF NOT EXISTS sessions (
  ticket_id     TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  session_id    TEXT NOT NULL,
  cwd           TEXT NOT NULL,
  branch        TEXT,
  name          TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  PRIMARY KEY (ticket_id, session_id)
);
