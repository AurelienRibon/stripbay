import { Database, SQLiteError } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { stripbayHome } from './config';
import SCHEMA from './schema.sql' with { type: 'text' };
import { TAG_COLORS } from './tag-rules';

// Everything the core library needs: the database and the data dir holding artifact files.
export interface Store {
  db: Database;
  home: string;
}

const SCHEMA_VERSION = 37;
const WAL_ATTEMPTS = 20;

// Only pull request URLs are kept, with nothing after the number: https://<host>/<owner>/<repo>/pull/<number>.
// They are stored in lowercase, their canonical form (pr-rules.ts).
const LEGACY_PR_URL = `pr_url GLOB 'https://*/*/*/pull/[0-9]*' AND pr_url NOT GLOB '*/pull/*[^0-9]*'`;

// The tag colors by index, as a table: (column1 index, column2 color).
const TAG_PALETTE = `(VALUES ${TAG_COLORS.map((color, index) => `(${index}, '${color}')`).join(', ')})`;

// Files stored with the type of their extension, which browsers download, while they hold text.
const TEXT_NAMES = [
  ...['md', 'markdown', 'csv', 'tsv', 'py', 'jsonl', 'ndjson', 'yaml', 'yml', 'toml', 'sh', 'sql', 'diff', 'patch'],
  ...['ts', 'tsx', 'js', 'mjs', 'vue', 'css', 'scss', 'go', 'rb', 'rs', 'java', 'c', 'h', 'xml', 'cfg', 'env', 'lock'],
]
  .map((ext) => `name LIKE '%.${ext}'`)
  .join(' OR ');

// Upgrades from the previous version, by version number. Version 1 is the first released schema.
const UPGRADES: Record<number, string[]> = {
  2: [
    'ALTER TABLE tickets ADD COLUMN claimed_session TEXT',
    // Tickets in doing were held by their most recently seen session.
    `UPDATE tickets SET claimed_session = (SELECT session_id FROM sessions s WHERE s.ticket_id = tickets.id
       ORDER BY s.last_seen_at DESC LIMIT 1) WHERE status = 'doing'`,
  ],
  3: ['ALTER TABLE apps ADD COLUMN private INTEGER NOT NULL DEFAULT 0'],
  4: [
    'ALTER TABLE apps ADD COLUMN manual_merge INTEGER NOT NULL DEFAULT 0',
    `CREATE TABLE pull_requests (
       url TEXT PRIMARY KEY,
       title TEXT NOT NULL DEFAULT '',
       state TEXT NOT NULL DEFAULT 'unknown',
       checks TEXT NOT NULL DEFAULT 'none',
       review TEXT NOT NULL DEFAULT 'none',
       mergeable TEXT NOT NULL DEFAULT 'unknown',
       merge_blocker TEXT,
       refreshed_at TEXT,
       refresh_error TEXT,
       created_at TEXT NOT NULL
     )`,
    `CREATE TABLE ticket_prs (
       ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
       pr_url TEXT NOT NULL REFERENCES pull_requests(url) ON DELETE CASCADE,
       approved_at TEXT,
       created_at TEXT NOT NULL,
       PRIMARY KEY (ticket_id, pr_url)
     )`,
    'CREATE INDEX ticket_prs_pr ON ticket_prs(pr_url)',
    // The single PR of a ticket becomes its first link. It is not approved: Stripbay merges nothing
    // for tickets closed before it knew how.
    `INSERT INTO pull_requests (url, created_at)
       SELECT lower(pr_url), min(updated_at) FROM tickets WHERE ${LEGACY_PR_URL} GROUP BY lower(pr_url)`,
    `INSERT INTO ticket_prs (ticket_id, pr_url, created_at)
       SELECT id, lower(pr_url), updated_at FROM tickets WHERE ${LEGACY_PR_URL}`,
    'ALTER TABLE tickets DROP COLUMN pr_url',
  ],
  5: [
    'ALTER TABLE sessions ADD COLUMN seen_event INTEGER NOT NULL DEFAULT 0',
    `ALTER TABLE pull_requests ADD COLUMN reported TEXT NOT NULL DEFAULT '[]'`,
  ],
  6: [
    `CREATE TABLE agent_launches (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       model TEXT NOT NULL,
       effort TEXT NOT NULL,
       launched_at TEXT NOT NULL
     )`,
    // The launches so far are only told by the events they left, titled with the model's display name.
    `INSERT INTO agent_launches (model, effort, launched_at)
       SELECT model.column1, effort.column1, events.created_at
       FROM events
       JOIN (VALUES ('claude-haiku-5-5', 'Haiku 5.5'), ('claude-sonnet-5-5', 'Sonnet 5.5'),
                    ('claude-opus-5-5', 'Opus 5.5'), ('claude-fable-5-2', 'Fable 5.2')) AS model
       JOIN (VALUES ('low'), ('medium'), ('high'), ('xhigh'), ('max')) AS effort
         ON events.title = 'Agent launched: ' || model.column2 || ', ' || effort.column1 || ' effort'
       WHERE events.kind = 'system'
       ORDER BY events.id`,
  ],
  7: ['ALTER TABLE tickets ADD COLUMN slug TEXT'],
  8: [
    `CREATE TABLE launched_sessions (
       session_id TEXT PRIMARY KEY,
       launched_at TEXT NOT NULL,
       removed_at TEXT
     )`,
    // The launches so far are only told by the events they left: the launch, then the claim of its session.
    `INSERT OR IGNORE INTO launched_sessions (session_id, launched_at)
       SELECT claim.session_id, launch.created_at
       FROM events launch
       JOIN events claim ON claim.id = launch.id + 1 AND claim.ticket_id = launch.ticket_id
       WHERE launch.kind = 'system' AND launch.author = 'user' AND launch.title LIKE 'Agent launched: %'
         AND claim.author = 'agent' AND claim.session_id IS NOT NULL`,
  ],
  9: ['ALTER TABLE sessions ADD COLUMN listener_pid INTEGER', 'ALTER TABLE sessions ADD COLUMN listening_since TEXT'],
  10: ['ALTER TABLE pull_requests ADD COLUMN fixing_since TEXT'],
  11: [
    `CREATE TABLE former_prefixes (
       prefix TEXT PRIMARY KEY,
       app TEXT NOT NULL REFERENCES apps(key) ON DELETE CASCADE
     )`,
  ],
  // The tickets already there stay as they are: only new ones go through the rewrite.
  12: ['ALTER TABLE tickets ADD COLUMN pending_rewrite TEXT'],
  13: [
    `ALTER TABLE apps ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'`,
    // Tags were free text: they become lowercase, and each app allows the ones its tickets carry, colored in
    // alphabetical order.
    `UPDATE tickets SET tags = (SELECT json_group_array(DISTINCT lower(trim(value))) FROM json_each(tickets.tags)
       WHERE trim(value) != '') WHERE tags != '[]'`,
    `UPDATE apps SET tags = (
       SELECT json_group_array(json_object('name', used.name, 'color', palette.column2) ORDER BY used.rank)
       FROM (SELECT name, row_number() OVER (ORDER BY name) - 1 AS rank
             FROM (SELECT DISTINCT value AS name FROM tickets, json_each(tickets.tags) WHERE tickets.app = apps.key))
         AS used
       JOIN ${TAG_PALETTE} AS palette ON palette.column1 = used.rank % ${TAG_COLORS.length})`,
  ],
  14: ['ALTER TABLE pull_requests ADD COLUMN ci_fixing_since TEXT'],
  15: ['ALTER TABLE apps DROP COLUMN description'],
  16: ['ALTER TABLE tickets ADD COLUMN pending_agent TEXT'],
  17: [
    'ALTER TABLE pull_requests ADD COLUMN head TEXT',
    'ALTER TABLE pull_requests ADD COLUMN head_branch TEXT',
    'ALTER TABLE pull_requests ADD COLUMN tidied_at TEXT',
    // What the pull requests of tickets closed so far left on this machine stays: Stripbay tidies up after those
    // it sees closed from now on.
    `UPDATE pull_requests SET tidied_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE state IN ('merged', 'closed') AND NOT EXISTS (
         SELECT 1 FROM ticket_prs l JOIN tickets t ON t.id = l.ticket_id
         WHERE l.pr_url = pull_requests.url AND t.status NOT IN ('done', 'dropped'))`,
    `CREATE TABLE pr_threads (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       pr_url TEXT NOT NULL REFERENCES pull_requests(url) ON DELETE CASCADE,
       node_id TEXT NOT NULL UNIQUE,
       path TEXT NOT NULL DEFAULT '',
       line INTEGER,
       resolved INTEGER NOT NULL DEFAULT 0,
       comments TEXT NOT NULL DEFAULT '[]'
     )`,
    'CREATE INDEX pr_threads_pr ON pr_threads(pr_url)',
  ],
  18: [
    `CREATE TABLE docket_journal (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       source TEXT NOT NULL,
       kind TEXT NOT NULL,
       title TEXT NOT NULL,
       detail TEXT NOT NULL DEFAULT '',
       ticket_id TEXT REFERENCES tickets(id) ON DELETE SET NULL,
       count INTEGER NOT NULL DEFAULT 1,
       first_at TEXT NOT NULL,
       at TEXT NOT NULL
     )`,
    'CREATE INDEX docket_journal_at ON docket_journal(at)',
  ],
  19: ['ALTER TABLE events ADD COLUMN handled_at TEXT', 'ALTER TABLE events ADD COLUMN handled_by TEXT'],
  20: [
    `CREATE TABLE agent_presets (
       model TEXT NOT NULL,
       effort TEXT NOT NULL,
       PRIMARY KEY (model, effort)
     )`,
    // The presets were the three setups launched most among the last 20 launches, the one used last first on a tie:
    // they stay, now chosen in Settings, and the launches are no longer counted.
    `INSERT INTO agent_presets (model, effort)
       SELECT model, effort FROM (SELECT id, model, effort FROM agent_launches ORDER BY id DESC LIMIT 20)
       GROUP BY model, effort ORDER BY count(*) DESC, max(id) DESC LIMIT 3`,
    'DROP TABLE agent_launches',
  ],
  21: [
    `CREATE TABLE denied_calls (
       event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
       session_id TEXT NOT NULL,
       tool TEXT NOT NULL,
       action TEXT NOT NULL,
       allowed INTEGER
     )`,
    'CREATE INDEX denied_calls_session ON denied_calls(session_id, tool)',
  ],
  22: [
    'ALTER TABLE denied_calls ADD COLUMN explanation TEXT',
    'ALTER TABLE denied_calls ADD COLUMN explaining INTEGER NOT NULL DEFAULT 0',
  ],
  // New files take their type from their content (artifactMime): stored text files open in a tab as plain text.
  23: [`UPDATE artifacts SET mime = 'text/plain;charset=utf-8' WHERE kind = 'file' AND (${TEXT_NAMES})`],
  24: [`ALTER TABLE apps ADD COLUMN agent_instructions TEXT NOT NULL DEFAULT ''`],
  // Tickets kept their tags in the order they were given: they take the order of the tags of their app, a tag it
  // does not have last.
  25: [
    `UPDATE tickets SET tags = (
       SELECT json_group_array(name ORDER BY rank, at)
       FROM (SELECT ticket_tag.value AS name, ticket_tag.key AS at,
                    coalesce((SELECT app_tag.key FROM apps, json_each(apps.tags) AS app_tag
                              WHERE apps.key = tickets.app AND json_extract(app_tag.value, '$.name') = ticket_tag.value),
                             1e9) AS rank
             FROM json_each(tickets.tags) AS ticket_tag))
     WHERE tags != '[]'`,
  ],
  26: ['ALTER TABLE tickets ADD COLUMN start_at TEXT'],
  // A comment made its session one of the agents of the ticket: a session that only commented on it is none.
  27: [
    `DELETE FROM sessions
     WHERE session_id IS NOT (SELECT claimed_session FROM tickets WHERE id = sessions.ticket_id)
       AND EXISTS (SELECT 1 FROM events WHERE ticket_id = sessions.ticket_id AND session_id = sessions.session_id
                     AND kind = 'comment')
       AND NOT EXISTS (SELECT 1 FROM events WHERE ticket_id = sessions.ticket_id AND session_id = sessions.session_id
                         AND kind != 'comment')`,
  ],
  28: [
    `CREATE TABLE pins (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       app TEXT NOT NULL REFERENCES apps(key) ON DELETE CASCADE,
       ticket_id TEXT REFERENCES tickets(id) ON DELETE SET NULL,
       artifact_id INTEGER UNIQUE REFERENCES artifacts(id) ON DELETE SET NULL,
       kind TEXT NOT NULL,
       name TEXT NOT NULL,
       caption TEXT NOT NULL DEFAULT '',
       file TEXT,
       link TEXT,
       mime TEXT,
       size INTEGER,
       created_at TEXT NOT NULL
     )`,
    'CREATE INDEX pins_app ON pins(app, id)',
  ],
  29: ['ALTER TABLE tickets ADD COLUMN waiting TEXT', 'ALTER TABLE tickets ADD COLUMN waiting_since TEXT'],
  // The tickets deleted so far left nothing to tell: only those deleted from now on are remembered.
  30: [
    `CREATE TABLE deleted_tickets (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       ticket_id TEXT NOT NULL,
       app TEXT NOT NULL REFERENCES apps(key) ON DELETE CASCADE,
       title TEXT NOT NULL,
       deleted_at TEXT NOT NULL
     )`,
    'CREATE INDEX deleted_tickets_app ON deleted_tickets(app, id)',
  ],
  // The journal and the events of the server go under the name of the product.
  31: [
    'ALTER TABLE docket_journal RENAME TO stripbay_journal',
    'DROP INDEX docket_journal_at',
    'CREATE INDEX stripbay_journal_at ON stripbay_journal(at)',
    `UPDATE events SET author = 'stripbay' WHERE author = 'docket'`,
    `UPDATE events SET handled_by = 'stripbay' WHERE handled_by = 'docket'`,
    `UPDATE tickets SET created_by = 'stripbay' WHERE created_by = 'docket'`,
  ],
  32: ['ALTER TABLE pins ADD COLUMN title TEXT'],
  33: [
    `CREATE TABLE local_merges (
       ticket_id TEXT PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
       root TEXT NOT NULL,
       branch TEXT NOT NULL,
       base TEXT NOT NULL,
       subject TEXT NOT NULL,
       body TEXT NOT NULL DEFAULT '',
       approved_at TEXT,
       blocker TEXT,
       fixing_since TEXT,
       merged_head TEXT,
       merge_commit TEXT,
       merged_at TEXT,
       tidied_at TEXT,
       created_at TEXT NOT NULL
     )`,
  ],
  34: [
    `CREATE TABLE asides (
       event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
       session_id TEXT NOT NULL,
       answer TEXT,
       error TEXT,
       asking INTEGER NOT NULL DEFAULT 1
     )`,
  ],
  // The tickets closed so far get no conclusion by themselves: only those closed from now on, and those the owner
  // asks one for.
  35: [
    `CREATE TABLE conclusions (
       ticket_id TEXT PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
       content TEXT,
       error TEXT,
       written_at TEXT,
       entry_id INTEGER,
       deliveries TEXT,
       said_until TEXT,
       asked INTEGER NOT NULL DEFAULT 0
     )`,
  ],
  36: ['ALTER TABLE asides ADD COLUMN follows INTEGER REFERENCES asides(event_id) ON DELETE CASCADE'],
  // An agent is chosen by the family of its model, no more by one version of it.
  37: ['haiku', 'sonnet', 'opus', 'fable'].flatMap((family) => [
    `UPDATE OR REPLACE agent_presets SET model = '${family}' WHERE model LIKE 'claude-${family}-%'`,
    `UPDATE tickets SET pending_agent = json_set(pending_agent, '$.model', '${family}')
       WHERE json_extract(pending_agent, '$.model') LIKE 'claude-${family}-%'`,
  ]),
};

export function openStore(home: string = stripbayHome()): Store {
  mkdirSync(home, { recursive: true });
  const db = new Database(databaseFile(home), { create: true, strict: true });
  db.run('PRAGMA busy_timeout = 5000');
  enableWal(db);
  db.run('PRAGMA foreign_keys = ON');
  migrate(db);
  return { db, home };
}

export function databaseFile(home: string): string {
  return join(home, 'stripbay.db');
}

// BEGIN IMMEDIATE takes the write lock up front, so concurrent processes serialize instead of failing
// on a read-to-write upgrade. Nested calls become savepoints.
export function writeTx<T>(store: Store, fn: () => T): T {
  return store.db.transaction(fn).immediate();
}

// Changes whenever another connection commits: a cheap way to know whether there is anything new to read.
export function dataVersion(store: Store): number {
  return store.db.query<{ data_version: number }, []>('PRAGMA data_version').get()?.data_version ?? 0;
}

export function nowIso(): string {
  return new Date().toISOString();
}

// The columns pointing to a table, read from the foreign keys so that a new one is never left out.
export function referencesTo(store: Store, table: string): { table: string; column: string }[] {
  return store.db
    .query<{ table: string; column: string }, [string]>(
      `SELECT m.name AS "table", f."from" AS "column"
       FROM sqlite_master m, pragma_foreign_key_list(m.name) f
       WHERE m.type = 'table' AND f."table" = ?`,
    )
    .all(table);
}

// Switching a new database to WAL fails with SQLITE_BUSY, without waiting on busy_timeout, when other
// processes open it at the same moment. Retry for a while instead.
function enableWal(db: Database): void {
  for (let attempt = 1; ; attempt++) {
    try {
      db.run('PRAGMA journal_mode = WAL');
      return;
    } catch (error) {
      const busy = error instanceof SQLiteError && error.code === 'SQLITE_BUSY';
      if (!busy || attempt === WAL_ATTEMPTS) throw error;
      Bun.sleepSync(10 * attempt);
    }
  }
}

// The version is read again under the write lock: when several processes open an old database at
// once, the first one upgrades it and the others find nothing left to do.
function migrate(db: Database): void {
  if (schemaVersion(db) >= SCHEMA_VERSION) return;
  db.transaction(() => {
    const version = schemaVersion(db);
    const statements = version === 0 ? [SCHEMA] : upgrades(version);
    for (const sql of statements) db.run(sql);
    db.run(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }).immediate();
}

function upgrades(fromVersion: number): string[] {
  return Object.entries(UPGRADES).flatMap(([version, statements]) => (Number(version) > fromVersion ? statements : []));
}

function schemaVersion(db: Database): number {
  return db.query<{ user_version: number }, []>('PRAGMA user_version').get()?.user_version ?? 0;
}
