-- Opened with: PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;
-- Timestamps are ISO 8601 UTC strings. Lists (paths, tags) are JSON arrays.
-- The current schema, for new databases. Existing ones are brought to it by the upgrades in db.ts.

CREATE TABLE IF NOT EXISTS apps (
  key         TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  prefix      TEXT NOT NULL UNIQUE,
  color       TEXT NOT NULL,
  paths       TEXT NOT NULL DEFAULT '[]',
  next_seq    INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  private     INTEGER NOT NULL DEFAULT 0, -- 1: left out of the web UI while it hides private apps
  manual_merge INTEGER NOT NULL DEFAULT 0, -- 1: the owner merges pull requests himself, Stripbay never does
  tags        TEXT NOT NULL DEFAULT '[]', -- [{ name, color }]: the only tags its tickets may carry
  agent_instructions TEXT NOT NULL DEFAULT '' -- what the owner tells every agent on its tickets (App.agentInstructions)
);

-- Prefixes an app had before its current one, when tickets carried them: their ids still find the tickets, and
-- no other app takes them.
CREATE TABLE IF NOT EXISTS former_prefixes (
  prefix TEXT PRIMARY KEY,
  app    TEXT NOT NULL REFERENCES apps(key) ON DELETE CASCADE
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
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at  TEXT,
  claimed_session TEXT,      -- agent session that claimed the ticket, while it is in doing
  slug       TEXT,           -- English words for its branch name (chart-flicker-on-phones), from the rewrite
  pending_rewrite TEXT,      -- JSON array of the settings left to the model, until the server rewrote the new ticket
  pending_agent TEXT,        -- JSON { model, effort } of the agent Stripbay launches by itself, until it does
  start_at   TEXT,           -- when that agent starts, set by the owner: NULL starts it once the ticket is rewritten
  waiting    TEXT,           -- in review or blocked, what it waits for outside (one line, may be ''): NULL calls for the owner
  waiting_since TEXT,        -- when the owner set it aside as waiting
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
  created_at TEXT NOT NULL,
  handled_at TEXT,           -- of a request: when it stopped calling for the owner, NULL while it does
  handled_by TEXT            -- who ended it: the owner did it, or the agent no longer needs him
);
CREATE INDEX IF NOT EXISTS events_ticket ON events(ticket_id, id);

-- The tickets the owner deleted: nothing else is left of them (deleted-tickets.ts).
CREATE TABLE IF NOT EXISTS deleted_tickets (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id  TEXT NOT NULL,   -- the id it had: no ticket gets it again
  app        TEXT NOT NULL REFERENCES apps(key) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  deleted_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS deleted_tickets_app ON deleted_tickets(app, id);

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

-- The artifacts the owner keeps on the page of their app, each a copy in <home>/pins/<app>/: it outlives its ticket.
-- Unpinning one deletes that copy, the original stays in its ticket.
CREATE TABLE IF NOT EXISTS pins (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  app         TEXT NOT NULL REFERENCES apps(key) ON DELETE CASCADE,
  ticket_id   TEXT REFERENCES tickets(id) ON DELETE SET NULL,            -- the ticket it came from, NULL once deleted
  artifact_id INTEGER UNIQUE REFERENCES artifacts(id) ON DELETE SET NULL, -- the artifact it copies, pinned once
  kind        TEXT NOT NULL,
  name        TEXT NOT NULL,
  caption     TEXT NOT NULL DEFAULT '',
  title       TEXT,           -- the name the owner gave it on the page, NULL to keep its own (caption, else name)
  file        TEXT,           -- file name inside <home>/pins/<app>/, NULL for links
  link        TEXT,           -- external URL, NULL for stored files
  mime        TEXT,
  size        INTEGER,
  created_at  TEXT NOT NULL   -- when it was pinned
);
CREATE INDEX IF NOT EXISTS pins_app ON pins(app, id);

-- The tool calls the auto mode of Claude Code refused to the agents Stripbay launched, each with the request Stripbay
-- made of it. One the owner allowed goes through when its session makes it again (denied.ts).
CREATE TABLE IF NOT EXISTS denied_calls (
  event_id   INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE, -- the request
  session_id TEXT NOT NULL,
  tool       TEXT NOT NULL,   -- Bash, Write, mcp__...
  action     TEXT NOT NULL,   -- what tells the call apart: the command of Bash, the JSON input of any other tool
  allowed    INTEGER,         -- the owner's verdict: 1 allowed, 0 refused, NULL while he gave none
  explanation TEXT,           -- JSON of what a language model says of the call (explain.ts), NULL without one
  explaining INTEGER NOT NULL DEFAULT 0 -- 1 while the call waits for that explanation
);
CREATE INDEX IF NOT EXISTS denied_calls_session ON denied_calls(session_id, tool);

-- The side questions of the owner to the agent of a ticket, each with the event that holds his words. A copy of
-- the conversation of a session answers, and the session itself is told nothing (asides.ts). A question may follow
-- up on another: the thread goes on from the first one.
CREATE TABLE IF NOT EXISTS asides (
  event_id   INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE, -- the question
  session_id TEXT NOT NULL,   -- the session whose conversation answers
  answer     TEXT,            -- markdown, NULL until it came
  error      TEXT,            -- why none came, NULL otherwise
  asking     INTEGER NOT NULL DEFAULT 1, -- 1 while the answer is on its way
  follows    INTEGER REFERENCES asides(event_id) ON DELETE CASCADE -- the question that opened its thread, NULL on it
);

-- What the tickets closed as done came to, each written by a language model from the timeline and from what the
-- agent said once the ticket closed, and again when something new is told of it (conclusions.ts). A ticket closed
-- before Stripbay wrote them has no row until the owner asks for its conclusion.
CREATE TABLE IF NOT EXISTS conclusions (
  ticket_id  TEXT PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  content    TEXT,            -- JSON of what the model wrote (ConclusionContent), NULL until it did
  error      TEXT,            -- why the last try wrote nothing, NULL otherwise
  written_at TEXT,            -- when the last try ended
  entry_id   INTEGER,         -- what that try read: the last entry of the timeline, 0 without one
  deliveries TEXT,            -- when the ticket closed, and where its pull requests and its branch stood
  said_until TEXT,            -- the last words of the agent in its conversation
  asked      INTEGER NOT NULL DEFAULT 0 -- 1: the owner asked for it, it is written without waiting
);

CREATE TABLE IF NOT EXISTS sessions (
  ticket_id     TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  session_id    TEXT NOT NULL,
  cwd           TEXT NOT NULL,
  branch        TEXT,
  name          TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  seen_event    INTEGER NOT NULL DEFAULT 0, -- last event `stripbay claim` reported to the session
  listener_pid  INTEGER,                    -- the `stripbay claim` process of the session listening on the ticket
  listening_since TEXT,                     -- when the session started listening, kept from one such process to the next
  PRIMARY KEY (ticket_id, session_id)
);

-- Pull requests of GitHub and merge requests of GitLab, with their state as the server last read it with gh or glab.
CREATE TABLE IF NOT EXISTS pull_requests (
  url           TEXT PRIMARY KEY, -- https://<host>/<owner>/<repo>/pull/<number>
  title         TEXT NOT NULL DEFAULT '',
  state         TEXT NOT NULL DEFAULT 'unknown',
  checks        TEXT NOT NULL DEFAULT 'none',
  review        TEXT NOT NULL DEFAULT 'none',
  mergeable     TEXT NOT NULL DEFAULT 'unknown',
  merge_blocker TEXT,             -- why Stripbay could not merge it though all its tickets are approved
  fixing_since  TEXT,             -- when an agent said it is fixing that blocker, cleared with it
  ci_fixing_since TEXT,           -- when an agent said it is fixing the red CI, cleared once it is not red anymore
  refreshed_at  TEXT,
  refresh_error TEXT,             -- why the last read failed
  created_at    TEXT NOT NULL,
  reported      TEXT NOT NULL DEFAULT '[]', -- keys of the red CIs, conflicts, reviews and comments already journaled
  head          TEXT,             -- sha of its last commit
  head_branch   TEXT,             -- the branch it merges
  tidied_at     TEXT              -- when Stripbay removed its worktree and branches, or found it could not
);

-- The review threads of the pull requests, as the server last read them: `stripbay resolve t<id>` closes one.
CREATE TABLE IF NOT EXISTS pr_threads (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  pr_url   TEXT NOT NULL REFERENCES pull_requests(url) ON DELETE CASCADE,
  node_id  TEXT NOT NULL UNIQUE,  -- GitHub's own id
  path     TEXT NOT NULL DEFAULT '',
  line     INTEGER,               -- NULL once the code it was written on changed
  resolved INTEGER NOT NULL DEFAULT 0,
  comments TEXT NOT NULL DEFAULT '[]' -- [{ author, bot, body, reviewId }], oldest first
);
CREATE INDEX IF NOT EXISTS pr_threads_pr ON pr_threads(pr_url);

-- A ticket may have several pull requests, a pull request may cover several tickets.
CREATE TABLE IF NOT EXISTS ticket_prs (
  ticket_id   TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  pr_url      TEXT NOT NULL REFERENCES pull_requests(url) ON DELETE CASCADE,
  approved_at TEXT,               -- when the owner approved the ticket with this PR linked
  created_at  TEXT NOT NULL,
  PRIMARY KEY (ticket_id, pr_url)
);
CREATE INDEX IF NOT EXISTS ticket_prs_pr ON ticket_prs(pr_url);

-- The branch of a ticket that Stripbay merges into the default branch on this machine once the owner approves:
-- the delivery of a repository it opens no pull request for (git/target.ts). One per ticket, its last.
CREATE TABLE IF NOT EXISTS local_merges (
  ticket_id    TEXT PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  root         TEXT NOT NULL,   -- the main checkout of the repository
  branch       TEXT NOT NULL,
  base         TEXT NOT NULL,   -- the default branch it goes into: main
  subject      TEXT NOT NULL,   -- of the commit the merge makes
  body         TEXT NOT NULL DEFAULT '',
  approved_at  TEXT,            -- when the owner approved the ticket with it delivered
  blocker      TEXT,            -- why the last try did not merge it
  fixing_since TEXT,            -- when an agent was told of that blocker
  merged_head  TEXT,            -- the last commit of the branch the merge took, NULL until merged
  merge_commit TEXT,            -- the commit it made, NULL until merged and when the default branch had it all
  merged_at    TEXT,
  tidied_at    TEXT,            -- when Stripbay tidied up after it
  created_at   TEXT NOT NULL
);

-- The setups one click away on the agent launcher, chosen in Settings.
CREATE TABLE IF NOT EXISTS agent_presets (
  model  TEXT NOT NULL,
  effort TEXT NOT NULL,
  PRIMARY KEY (model, effort)
);
INSERT INTO agent_presets (model, effort)
  VALUES ('opus', 'high'), ('opus', 'xhigh'), ('fable', 'high');

-- The sessions Stripbay started itself: the only ones it removes from Claude Code's background sessions, once
-- their work is over (launched.ts).
CREATE TABLE IF NOT EXISTS launched_sessions (
  session_id  TEXT PRIMARY KEY,
  launched_at TEXT NOT NULL,
  removed_at  TEXT              -- when Stripbay removed it from Claude Code, or found it gone
);

-- Stripbay's own journal: what the server does in the background and the problems it meets. A problem repeated
-- with nothing else from its source in between stays one row, counted. Kept 14 days, 5000 rows at most.
CREATE TABLE IF NOT EXISTS stripbay_journal (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  source     TEXT NOT NULL,
  kind       TEXT NOT NULL,   -- action | problem
  title      TEXT NOT NULL,
  detail     TEXT NOT NULL DEFAULT '', -- what the tools said
  ticket_id  TEXT REFERENCES tickets(id) ON DELETE SET NULL,
  count      INTEGER NOT NULL DEFAULT 1,
  first_at   TEXT NOT NULL,
  at         TEXT NOT NULL   -- the last time it happened
);
CREATE INDEX IF NOT EXISTS stripbay_journal_at ON stripbay_journal(at);
