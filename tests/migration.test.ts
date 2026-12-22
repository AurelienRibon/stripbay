import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentPresets } from '../src/core/agent-presets';
import { getApp, updateApp } from '../src/core/apps';
import { askAside, followUpAside, pendingAsides } from '../src/core/asides';
import { askConclusion, conclusionsToWrite } from '../src/core/conclude';
import { USER } from '../src/core/context';
import { openStore, type Store } from '../src/core/db';
import { listJournal, recordJournal } from '../src/core/stripbay-journal';
import { isAllowed, requestDenied } from '../src/core/denied';
import { listEvents } from '../src/core/events';
import { pendingExplanations } from '../src/core/explain';
import { addEntry } from '../src/core/journal';
import { localMergeOf, recordLocalDelivery } from '../src/core/local-merges';
import { handleRequest } from '../src/core/requests';
import { ticketPrs } from '../src/core/prs';
import { listOwnerMoves } from '../src/core/owner-moves';
import { dueAgents } from '../src/core/pending-agent';
import { appPins, renamePin } from '../src/core/pins';
import { pendingRewrites } from '../src/core/rewrite';
import { prsToTidy } from '../src/core/tidy';
import { listeningSince } from '../src/core/listeners';
import { seenEventId, ticketSessions } from '../src/core/sessions';
import { TAG_COLORS } from '../src/core/tag-rules';
import { createTicket, deleteTicket, getTicket, getTicketDetail, updateTicket } from '../src/core/tickets';
import { setWaiting } from '../src/core/waiting';
import { agent, runCli, tempDir } from './helpers';

const CURRENT_VERSION = 37;
const OLD_PR = 'https://github.com/acme/storm/pull/7';

// A database as created by an older release, with a ticket in doing that has a pull request.
function oldDatabase(version: 1 | 2 | 3): string {
  const home = tempDir();
  const db = new Database(join(home, 'stripbay.db'), { create: true });
  db.run('PRAGMA journal_mode = WAL');
  db.run(readFileSync(join(import.meta.dir, `fixtures/schema-v${version}.sql`), 'utf8'));
  db.run(`PRAGMA user_version = ${version}`);
  db.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
          VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
  db.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, branch, pr_url, created_by,
                               created_at, updated_at)
          VALUES ('STORM-1', 'storm', 1, 'bug', 'doing', 'high', 'Old ticket', 'fix/old', '${OLD_PR}', 'user',
                  '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
  for (const [session, seen] of [
    ['first', '2026-01-01T10:00:00Z'],
    ['latest', '2026-01-02T10:00:00Z'],
  ]) {
    db.run(
      `INSERT INTO sessions (ticket_id, session_id, cwd, first_seen_at, last_seen_at) VALUES ('STORM-1', ?, '/x', ?, ?)`,
      [session ?? '', seen ?? '', seen ?? ''],
    );
  }
  db.close();
  return home;
}

describe('schema upgrade', () => {
  test('keeps the data of a version 1 database and records who holds tickets in doing', () => {
    const store = openStore(oldDatabase(1));
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getTicket(store, 'STORM-1')).toMatchObject({ title: 'Old ticket', status: 'doing', branch: 'fix/old' });
    const row = store.db.query<{ claimed_session: string }, []>('SELECT claimed_session FROM tickets').get();
    expect(row?.claimed_session).toBe('latest');
  });

  test('keeps the data of a version 2 database and makes its apps public', () => {
    const store = openStore(oldDatabase(2));
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getApp(store, 'storm')).toMatchObject({ name: 'STORM', private: false });
    expect(getTicket(store, 'STORM-1')).toMatchObject({ title: 'Old ticket', status: 'doing', branch: 'fix/old' });
  });

  test('turns the PR of a version 3 ticket into its first link, not approved, and apps merge automatically', () => {
    const home = oldDatabase(3);
    const old = new Database(join(home, 'stripbay.db'));
    const insert = old.query(
      `INSERT INTO tickets (id, app, seq, type, status, priority, title, pr_url, created_by, created_at, updated_at)
       VALUES (?, 'storm', ?, 'bug', 'done', 'high', ?, ?, 'user', '2026-01-03T00:00:00Z', '2026-01-03T00:00:00Z')`,
    );
    insert.run('STORM-2', 2, 'Same PR', 'https://GitHub.com/Acme/storm/pull/7');
    insert.run('STORM-3', 3, 'Not a PR', 'https://example.com/x');
    insert.run('STORM-4', 4, 'Not the PR itself', `${OLD_PR}/files`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getApp(store, 'storm').manualMerge).toBe(false);
    expect(ticketPrs(store, 'STORM-1')).toMatchObject([
      {
        url: OLD_PR,
        number: 7,
        state: 'unknown',
        links: [
          { ticketId: 'STORM-1', approved: false },
          { ticketId: 'STORM-2', approved: false },
        ],
      },
    ]);
    expect(ticketPrs(store, 'STORM-3')).toEqual([]);
    expect(ticketPrs(store, 'STORM-4')).toEqual([]);
    expect(getTicket(store, 'STORM-1')).toMatchObject({ title: 'Old ticket', status: 'doing', branch: 'fix/old' });
  });

  test('keeps the sessions and pull requests of a version 4 database, with nothing reported yet', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v4.sql'), 'utf8'));
    old.run('PRAGMA user_version = 4');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'review', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO sessions (ticket_id, session_id, cwd, first_seen_at, last_seen_at)
             VALUES ('STORM-1', 's1', '/x', '2026-01-01T10:00:00Z', '2026-01-01T10:00:00Z')`);
    old.run(`INSERT INTO pull_requests (url, state, created_at) VALUES ('${OLD_PR}', 'open', '2026-01-01T00:00:00Z')`);
    old.run(
      `INSERT INTO ticket_prs (ticket_id, pr_url, created_at) VALUES ('STORM-1', '${OLD_PR}', '2026-01-01T00:00:00Z')`,
    );
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(ticketPrs(store, 'STORM-1')).toMatchObject([{ url: OLD_PR, state: 'open' }]);
    expect(seenEventId(store, 'STORM-1', 's1')).toBe(0);
    expect(store.db.query('SELECT reported FROM pull_requests').all()).toEqual([{ reported: '[]' }]);
  });

  test('turns the launch events of a version 5 database into the presets launched most', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v5.sql'), 'utf8'));
    old.run('PRAGMA user_version = 5');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'doing', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    const insert = old.query(
      `INSERT INTO events (ticket_id, kind, author, title, created_at) VALUES ('STORM-1', ?, 'user', ?, ?)`,
    );
    insert.run('system', 'Agent launched: Fable 5.2, medium effort', '2026-01-01T10:00:00Z');
    insert.run('comment', 'Agent launched: Opus 5.5, max effort', '2026-01-01T11:00:00Z');
    insert.run('system', 'Agent launched: Opus 4, high effort', '2026-01-01T12:00:00Z');
    insert.run('system', 'Agent launched: Opus 5.5, xhigh effort', '2026-01-01T13:00:00Z');
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(agentPresets(store)).toEqual([
      { model: 'opus', effort: 'xhigh' },
      { model: 'fable', effort: 'medium' },
    ]);
  });

  test('gives the tickets of a version 6 database no slug: their branch is named from the title', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v6.sql'), 'utf8'));
    old.run('PRAGMA user_version = 6');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, branch, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'doing', 'high', 'Old ticket', 'storm-1', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getTicket(store, 'STORM-1')).toMatchObject({ title: 'Old ticket', branch: 'storm-1', slug: null });
  });

  test('records the sessions a version 7 database launched, from the events of their launch', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v7.sql'), 'utf8'));
    old.run('PRAGMA user_version = 7');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'doing', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    const insert = old.query(
      `INSERT INTO events (ticket_id, kind, author, title, session_id, created_at) VALUES ('STORM-1', 'system', ?, ?, ?, ?)`,
    );
    insert.run('user', 'Agent launched: Opus 5.5, high effort', null, '2026-01-01T10:00:00Z');
    insert.run('agent', 'Status: todo → doing', 'launched', '2026-01-01T10:00:00Z');
    insert.run('agent', 'Claimed, taking over from launched', 'by-hand', '2026-01-01T11:00:00Z');
    insert.run('user', 'Agent launched: Opus 5.5, high effort', null, '2026-01-01T12:00:00Z');
    insert.run('user', 'Status: doing → todo', null, '2026-01-01T12:00:00Z');
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(store.db.query('SELECT * FROM launched_sessions').all()).toEqual([
      { session_id: 'launched', launched_at: '2026-01-01T10:00:00Z', removed_at: null },
    ]);
  });

  test('keeps the sessions of a version 8 database, none of them listening', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v8.sql'), 'utf8'));
    old.run('PRAGMA user_version = 8');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'review', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO sessions (ticket_id, session_id, cwd, first_seen_at, last_seen_at, seen_event)
             VALUES ('STORM-1', 's1', '/x', '2026-01-01T10:00:00Z', '2026-01-01T10:00:00Z', 4)`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(ticketSessions(store, 'STORM-1', new Map())).toMatchObject([
      { sessionId: 's1', seenEventId: 4, listening: false },
    ]);
    expect(listeningSince(store, ['STORM-1'], 's1', new Date('2026-01-01T10:01:00Z'))).toBe('2026-01-01T10:01:00.000Z');
  });

  test('keeps the blocked pull requests of a version 9 database, no agent fixing them yet', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v9.sql'), 'utf8'));
    old.run('PRAGMA user_version = 9');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'done', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO pull_requests (url, state, mergeable, merge_blocker, created_at)
             VALUES ('${OLD_PR}', 'open', 'conflicting', 'conflict', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO ticket_prs (ticket_id, pr_url, approved_at, created_at)
             VALUES ('STORM-1', '${OLD_PR}', '2026-01-01T10:00:00Z', '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(ticketPrs(store, 'STORM-1')).toMatchObject([{ mergeBlocker: 'conflict', fixingSince: null }]);
  });

  test('keeps the tickets of a version 10 database, whose apps can then take a new prefix', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v10.sql'), 'utf8'));
    old.run('PRAGMA user_version = 10');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'done', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    updateApp(store, 'storm', { prefix: 'ST' });
    expect(getTicket(store, 'STORM-1')).toMatchObject({ id: 'ST-1', title: 'Old ticket' });
  });

  test('leaves the tickets of a version 11 database as written: only new tickets wait for a rewrite', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v11.sql'), 'utf8'));
    old.run('PRAGMA user_version = 11');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'todo', 'high', 'Old ticket', 'agent',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(pendingRewrites(store)).toEqual([]);
    createTicket(store, { app: 'storm', title: 'New ticket' }, USER);
    expect(pendingRewrites(store).map((pending) => pending.ticket.id)).toEqual(['STORM-2']);
  });

  test('gives the apps of a version 12 database the tags their tickets carry, in lowercase', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v12.sql'), 'utf8'));
    old.run('PRAGMA user_version = 12');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 3, '2026-01-01T00:00:00Z'),
                    ('luck', 'Luck', 'LUCK', '#000000', 1, '2026-01-01T00:00:00Z')`);
    const insert = old.query(
      `INSERT INTO tickets (id, app, seq, type, status, priority, title, tags, created_by, created_at, updated_at)
       VALUES (?, 'storm', ?, 'bug', 'todo', 'high', 'Old', ?, 'user', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    );
    insert.run('STORM-1', 1, '["Pitch", " ingest", ""]');
    insert.run('STORM-2', 2, '["pitch", "health"]');
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getApp(store, 'storm').tags).toEqual([
      { name: 'health', color: TAG_COLORS[0] },
      { name: 'ingest', color: TAG_COLORS[1] },
      { name: 'pitch', color: TAG_COLORS[2] },
    ]);
    expect(getApp(store, 'luck').tags).toEqual([]);
    expect(getTicket(store, 'STORM-1').tags.toSorted()).toEqual(['ingest', 'pitch']);
  });

  test('keeps the pull requests of a version 13 database, no agent fixing their red CI yet', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v13.sql'), 'utf8'));
    old.run('PRAGMA user_version = 13');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'review', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO pull_requests (url, state, checks, created_at)
             VALUES ('${OLD_PR}', 'open', 'failing', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO ticket_prs (ticket_id, pr_url, created_at)
             VALUES ('STORM-1', '${OLD_PR}', '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(ticketPrs(store, 'STORM-1')).toMatchObject([{ checks: 'failing', ciFixingSince: null }]);
  });

  test('drops the descriptions of the apps of a version 14 database, keeping the apps', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v14.sql'), 'utf8'));
    old.run('PRAGMA user_version = 14');
    old.run(`INSERT INTO apps (key, name, prefix, color, description, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 'Journal app', 1, '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getApp(store, 'storm')).toMatchObject({ name: 'STORM', prefix: 'STORM' });
    const columns = store.db.query<{ name: string }, []>('PRAGMA table_info(apps)').all();
    expect(columns.map((column) => column.name)).not.toContain('description');
  });

  test('keeps the tickets of a version 15 database, none waiting for an agent', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v15.sql'), 'utf8'));
    old.run('PRAGMA user_version = 15');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'todo', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getTicket(store, 'STORM-1')).toMatchObject({ title: 'Old ticket', pendingAgent: null });
    expect(dueAgents(store)).toEqual([]);
  });

  test('keeps the pull requests of a version 16 database, with no review thread read yet and nothing to tidy up after', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v16.sql'), 'utf8'));
    old.run('PRAGMA user_version = 16');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'review', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO pull_requests (url, state, checks, reported, created_at)
             VALUES ('${OLD_PR}', 'open', 'failing', '["ci:abc123"]', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO ticket_prs (ticket_id, pr_url, created_at)
             VALUES ('STORM-1', '${OLD_PR}', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-2', 'storm', 2, 'bug', 'done', 'high', 'Closed ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.run(
      `INSERT INTO pull_requests (url, state, created_at) VALUES ('${OLD_PR}0', 'merged', '2026-01-01T00:00:00Z')`,
    );
    old.run(`INSERT INTO ticket_prs (ticket_id, pr_url, created_at)
             VALUES ('STORM-2', '${OLD_PR}0', '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(ticketPrs(store, 'STORM-1')).toMatchObject([{ state: 'open', checks: 'failing' }]);
    expect(getTicketDetail(store, 'STORM-1', new Map()).threads).toEqual([]);
    // What a pull request merged for a ticket closed before the upgrade left here is not Stripbay's to remove.
    expect(prsToTidy(store, new Map())).toEqual([]);
    const tidied = store.db.query(`SELECT tidied_at IS NOT NULL AS tidied FROM pull_requests WHERE state = 'merged'`);
    expect(tidied.get()).toEqual({ tidied: 1 });
    const open = `SELECT head, head_branch, tidied_at, reported FROM pull_requests WHERE state = 'open'`;
    expect(store.db.query(open).get()).toEqual({
      head: null,
      head_branch: null,
      tidied_at: null,
      reported: '["ci:abc123"]',
    });
  });

  test('gives a version 17 database an empty journal of its own', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v17.sql'), 'utf8'));
    old.run('PRAGMA user_version = 17');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'todo', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(listJournal(store, { limit: 10 })).toEqual([]);
    recordJournal(store, { source: 'agents', kind: 'action', title: 'Launched', ticketId: 'STORM-1' });
    expect(listJournal(store, { limit: 10 })).toMatchObject([{ ticketId: 'STORM-1', ticketTitle: 'Old ticket' }]);
  });

  test('keeps the timeline of a version 18 database, where an agent can now make requests', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v18.sql'), 'utf8'));
    old.run('PRAGMA user_version = 18');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'blocked', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO events (ticket_id, kind, author, title, created_at)
             VALUES ('STORM-1', 'question', 'agent', 'Blue or green?', '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(listEvents(store, 'STORM-1')).toMatchObject([{ kind: 'question', title: 'Blue or green?', handled: null }]);
    const request = addEntry(store, 'STORM-1', { kind: 'request', title: 'A key' }, agent('s1'));
    expect(handleRequest(store, request.id, USER).handled?.by).toBe('user');
    expect(getTicket(store, 'STORM-1').status).toBe('blocked');
  });

  test('keeps the three setups a version 19 database launched most as its presets, the one used last on a tie', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v19.sql'), 'utf8'));
    old.run('PRAGMA user_version = 19');
    const insert = old.query(`INSERT INTO agent_launches (model, effort, launched_at) VALUES (?, ?, 'x')`);
    const launches: [string, string, number][] = [
      ['claude-haiku-5-5', 'max', 30], // only the last 20 launches count: none of these
      ['claude-fable-5-2', 'high', 6],
      ['claude-sonnet-5-5', 'low', 4],
      ['claude-opus-5-5', 'xhigh', 6],
      ['claude-haiku-5-5', 'low', 4],
    ];
    for (const [model, effort, times] of launches) for (let i = 0; i < times; i++) insert.run(model, effort);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(agentPresets(store)).toEqual([
      { model: 'haiku', effort: 'low' },
      { model: 'opus', effort: 'xhigh' },
      { model: 'fable', effort: 'high' },
    ]);
    const tables = store.db.query(`SELECT name FROM sqlite_master WHERE name = 'agent_launches'`).all();
    expect(tables).toEqual([]);
  });

  test('keeps the requests of a version 20 database, none of them of a call auto mode refused', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v20.sql'), 'utf8'));
    old.run('PRAGMA user_version = 20');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at,
                                  claimed_session)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'doing', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 's1')`);
    old.run(`INSERT INTO sessions (ticket_id, session_id, cwd, first_seen_at, last_seen_at)
             VALUES ('STORM-1', 's1', '/x', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO events (ticket_id, kind, author, title, session_id, created_at)
             VALUES ('STORM-1', 'request', 'agent', 'A key', 's1', '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(listEvents(store, 'STORM-1')).toMatchObject([
      { kind: 'request', title: 'A key', handled: null, denied: null },
    ]);
    const call = { sessionId: 's1', tool: 'Bash', input: { command: 'pm2 restart api' }, reason: '' };
    const request = requestDenied(store, call);
    expect(request).toMatchObject({ ticketId: 'STORM-1', denied: { allowed: null } });
    handleRequest(store, request?.id ?? 0, USER, '', 'allowed');
    expect(isAllowed(store, call)).toBe(true);
  });

  test('keeps the calls auto mode refused of a version 21 database, none of them explained', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v21.sql'), 'utf8'));
    old.run('PRAGMA user_version = 21');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at,
                                  claimed_session)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'doing', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 's1')`);
    old.run(`INSERT INTO sessions (ticket_id, session_id, cwd, first_seen_at, last_seen_at)
             VALUES ('STORM-1', 's1', '/x', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO events (id, ticket_id, kind, author, title, session_id, created_at)
             VALUES (7, 'STORM-1', 'request', 'agent', 'Allow the command: pm2 restart api', 's1',
                     '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO denied_calls (event_id, session_id, tool, action, allowed)
             VALUES (7, 's1', 'Bash', 'pm2 restart api', 1)`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(listEvents(store, 'STORM-1')).toMatchObject([
      { kind: 'request', denied: { action: 'pm2 restart api', allowed: true, explanation: null, explaining: false } },
    ]);
    expect(pendingExplanations(store)).toEqual([]);
    const request = requestDenied(store, { sessionId: 's1', tool: 'Bash', input: { command: 'pm2 logs' }, reason: '' });
    expect(pendingExplanations(store)).toMatchObject([{ eventId: request?.id }]);
  });

  test('opens the text files of a version 22 database in a tab, archives still downloaded', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v22.sql'), 'utf8'));
    old.run('PRAGMA user_version = 22');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'doing', 'high', 'Old ticket', 'user',
                     '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO events (id, ticket_id, kind, author, title, created_at)
             VALUES (7, 'STORM-1', 'progress', 'agent', 'Files', '2026-01-01T00:00:00Z')`);
    for (const [name, mime] of [
      ['promote.PY', 'application/octet-stream'],
      ['notes.md', 'text/markdown'],
      ['sources.tgz', 'application/octet-stream'],
      ['plan.pdf', 'application/pdf'],
    ]) {
      old.run(
        `INSERT INTO artifacts (event_id, ticket_id, kind, name, file, mime, size, created_at)
               VALUES (7, 'STORM-1', 'file', ?, ?, ?, 1, '2026-01-01T00:00:00Z')`,
        [name ?? '', `7-${name}`, mime ?? ''],
      );
    }
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(listEvents(store, 'STORM-1')[0]?.artifacts.map((artifact) => artifact.mime)).toEqual([
      'text/plain;charset=utf-8',
      'text/plain;charset=utf-8',
      'application/octet-stream',
      'application/pdf',
    ]);
  });

  test('gives the apps of a version 23 database no instructions for their agents', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v23.sql'), 'utf8'));
    old.run('PRAGMA user_version = 23');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 1, '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getApp(store, 'storm')).toMatchObject({ name: 'STORM', agentInstructions: '' });
    updateApp(store, 'storm', { agentInstructions: 'Use bun.' });
    expect(getApp(store, 'storm').agentInstructions).toBe('Use bun.');
  });

  test('puts the tags of the tickets of a version 24 database in the order of their app', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v24.sql'), 'utf8'));
    old.run('PRAGMA user_version = 24');
    const tags = JSON.stringify(['ingest', 'pitch', 'live'].map((name) => ({ name, color: TAG_COLORS[0] })));
    old.run(
      `INSERT INTO apps (key, name, prefix, color, next_seq, tags, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 4, ?, '2026-01-01T00:00:00Z')`,
      [tags],
    );
    for (const [seq, tags] of [
      [1, '["live","pitch","ingest"]'],
      [2, '["gone","pitch"]'],
      [3, '[]'],
    ] as const) {
      old.run(
        `INSERT INTO tickets (id, app, seq, type, status, priority, title, tags, created_by, created_at, updated_at)
         VALUES (?, 'storm', ?, 'bug', 'todo', 'normal', 't', ?, 'user', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        [`STORM-${seq}`, seq, tags],
      );
    }
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(['STORM-1', 'STORM-2', 'STORM-3'].map((id) => getTicket(store, id).tags)).toEqual([
      ['ingest', 'pitch', 'live'],
      ['pitch', 'gone'],
      [],
    ]);
  });

  test('leaves the tickets of a version 25 database unscheduled', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v25.sql'), 'utf8'));
    old.run('PRAGMA user_version = 25');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(
      `INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at, pending_agent)
       VALUES ('STORM-1', 'storm', 1, 'bug', 'todo', 'normal', 't', 'user', '2026-01-01T00:00:00Z',
               '2026-01-01T00:00:00Z', '{"model":"claude-opus-5-5","effort":"high"}')`,
    );
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getTicket(store, 'STORM-1')).toMatchObject({ startAt: null, pendingAgent: { model: 'opus' } });
    expect(dueAgents(store)).toEqual([
      { ticketId: 'STORM-1', agent: { model: 'opus', effort: 'high' }, startAt: null },
    ]);
  });

  test('drops the sessions of a version 26 database that only commented on a ticket, keeping its agents', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v26.sql'), 'utf8'));
    old.run('PRAGMA user_version = 26');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(
      `INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at,
                            claimed_session)
       VALUES ('STORM-1', 'storm', 1, 'bug', 'doing', 'normal', 't', 'user', '2026-01-01T00:00:00Z',
               '2026-01-01T00:00:00Z', 'holder')`,
    );
    // worker: logged then commented; commenter: only commented; holder: claimed, only commented; silent: no entry.
    for (const [session, kind] of [
      ['worker', 'progress'],
      ['worker', 'comment'],
      ['commenter', 'comment'],
      ['holder', 'comment'],
    ]) {
      old.run(
        `INSERT INTO events (ticket_id, kind, author, title, session_id, created_at)
         VALUES ('STORM-1', ?, 'agent', 't', ?, '2026-01-01T00:00:00Z')`,
        [kind ?? '', session ?? ''],
      );
    }
    for (const session of ['worker', 'commenter', 'holder', 'silent']) {
      old.run(
        `INSERT INTO sessions (ticket_id, session_id, cwd, first_seen_at, last_seen_at)
         VALUES ('STORM-1', ?, '/x', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        [session],
      );
    }
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    const sessions = ticketSessions(store, 'STORM-1', new Map()).map((session) => session.sessionId);
    expect(sessions.sort()).toEqual(['holder', 'silent', 'worker']);
  });

  test('keeps the artifacts of a version 27 database, none of them pinned', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v27.sql'), 'utf8'));
    old.run('PRAGMA user_version = 27');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(
      `INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
       VALUES ('STORM-1', 'storm', 1, 'bug', 'review', 'normal', 't', 'user', '2026-01-01T00:00:00Z',
               '2026-01-01T00:00:00Z')`,
    );
    old.run(`INSERT INTO events (id, ticket_id, kind, author, title, created_at)
             VALUES (1, 'STORM-1', 'progress', 'agent', 'Report', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO artifacts (event_id, ticket_id, kind, name, file, mime, size, created_at)
             VALUES (1, 'STORM-1', 'html', 'report.html', '1-report.html', 'text/html', 9, '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    const [event] = getTicketDetail(store, 'STORM-1', new Map()).events.filter((entry) => entry.kind === 'progress');
    expect(event?.artifacts).toMatchObject([{ name: 'report.html', pinId: null }]);
    expect(appPins(store, 'storm')).toEqual([]);
  });

  test('upgrades a version 28 database, where no ticket waits on someone else', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v28.sql'), 'utf8'));
    old.run('PRAGMA user_version = 28');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(
      `INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
       VALUES ('STORM-1', 'storm', 1, 'bug', 'review', 'normal', 't', 'user', '2026-01-01T00:00:00Z',
               '2026-01-01T00:00:00Z')`,
    );
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getTicket(store, 'STORM-1')).toMatchObject({ status: 'review', waiting: null });
    expect(setWaiting(store, 'STORM-1', 'A review by a colleague', USER).waiting?.reason).toBe(
      'A review by a colleague',
    );
  });

  test('upgrades a version 29 database, where the tickets deleted so far left nothing', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v29.sql'), 'utf8'));
    old.run('PRAGMA user_version = 29');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(
      `INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
       VALUES ('STORM-1', 'storm', 1, 'bug', 'todo', 'normal', 'Old ticket', 'user', '2026-01-01T00:00:00Z',
               '2026-01-01T00:00:00Z')`,
    );
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(listOwnerMoves(store, 'storm', 10)).toEqual([]);
    deleteTicket(store, 'STORM-1', USER);
    expect(listOwnerMoves(store, 'storm', 10)).toMatchObject([
      { kind: 'deleted', ticketId: 'STORM-1', ticketTitle: 'Old ticket' },
    ]);
  });

  test('upgrades a version 30 database: the journal and the events of the server take the name Stripbay', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v30.sql'), 'utf8'));
    old.run('PRAGMA user_version = 30');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(
      `INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
       VALUES ('STORM-1', 'storm', 1, 'bug', 'review', 'normal', 't', 'user', '2026-01-01T00:00:00Z',
               '2026-01-01T00:00:00Z')`,
    );
    old.run(`INSERT INTO events (ticket_id, kind, author, title, created_at, handled_at, handled_by) VALUES
             ('STORM-1', 'system', 'docket', 'PR #7 merged as 4f2a9c1', '2026-01-01T00:00:00Z', NULL, NULL),
             ('STORM-1', 'request', 'agent', 'Allow gh', '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z', 'docket')`);
    const recently = new Date(Date.now() - 60_000).toISOString(); // the journal lets old entries go
    old.run(
      `INSERT INTO docket_journal (source, kind, title, ticket_id, first_at, at)
       VALUES ('update', 'action', 'Restarting on 4f2a9c1', 'STORM-1', ?, ?)`,
      [recently, recently],
    );
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(listEvents(store, 'STORM-1').map((event) => [event.author, event.handled?.by ?? null])).toEqual([
      ['stripbay', null],
      ['agent', 'stripbay'],
    ]);
    recordJournal(store, { source: 'update', kind: 'action', title: 'In service: 4f2a9c1' });
    expect(listJournal(store, { limit: 10 }).map((entry) => entry.title)).toEqual([
      'In service: 4f2a9c1',
      'Restarting on 4f2a9c1',
    ]);
  });

  test('upgrades a version 31 database, its pins keeping their own names', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v31.sql'), 'utf8'));
    old.run('PRAGMA user_version = 31');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 1, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO pins (app, kind, name, caption, link, created_at)
             VALUES ('storm', 'link', 'PR', 'The fix', 'https://github.com/acme/storm/pull/7', '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    const [pin] = appPins(store, 'storm');
    expect(pin).toMatchObject({ name: 'PR', caption: 'The fix', title: null });
    if (pin) expect(renamePin(store, pin.id, 'Storm fix').title).toBe('Storm fix');
  });

  test('upgrades a version 32 database, whose tickets have no branch to merge here yet', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v32.sql'), 'utf8'));
    old.run('PRAGMA user_version = 32');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'review', 'normal', 'Fix', 'user', '2026-01-01T00:00:00Z',
                     '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getTicketDetail(store, 'STORM-1', new Map()).localMerge).toBeNull();
    const delivery = { root: '/x', branch: 'storm-1-fix', base: 'main', subject: 'Fix (STORM-1)', body: '' };
    recordLocalDelivery(store, 'STORM-1', delivery, '2026-01-02T00:00:00Z');
    expect(localMergeOf(store, 'STORM-1')).toMatchObject({ branch: 'storm-1-fix', base: 'main', approved: false });
  });

  test('upgrades a version 33 database, whose tickets take side questions from then on', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v33.sql'), 'utf8'));
    old.run('PRAGMA user_version = 33');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'review', 'normal', 'Fix', 'user', '2026-01-01T00:00:00Z',
                     '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO events (ticket_id, kind, title, author, session_id, created_at)
             VALUES ('STORM-1', 'summary', 'Fixed', 'agent', 'latest', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO sessions (ticket_id, session_id, cwd, first_seen_at, last_seen_at)
             VALUES ('STORM-1', 'latest', '/x', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(listEvents(store, 'STORM-1').map((event) => event.aside)).toEqual([null]);
    const asked = askAside(store, 'STORM-1', { title: 'Why this fix?' });
    expect(asked.aside).toEqual({ sessionId: 'latest', answer: null, error: null, asking: true, follows: null });
    expect(pendingAsides(store).map((aside) => aside.eventId)).toEqual([asked.id]);
  });

  test('upgrades a version 34 database, whose tickets closed so far get no conclusion by themselves', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v34.sql'), 'utf8'));
    old.run('PRAGMA user_version = 34');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 3, '2026-01-01T00:00:00Z')`);
    for (const [seq, status, closedAt] of [
      [1, 'done', '2026-01-01T00:00:00Z'],
      [2, 'review', null],
    ] as const) {
      old.run(
        `INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at, closed_at)
         VALUES (?, 'storm', ?, 'bug', ?, 'normal', 'Fix', 'user', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', ?)`,
        [`STORM-${seq}`, seq, status, closedAt],
      );
      old.run(
        `INSERT INTO events (ticket_id, kind, title, author, created_at)
         VALUES (?, 'summary', 'Fixed', 'agent', '2026-01-01T00:00:00Z')`,
        [`STORM-${seq}`],
      );
    }
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getTicketDetail(store, 'STORM-1', new Map()).conclusion).toBeNull();
    expect(conclusionsToWrite(store, new Map())).toEqual([]);

    updateTicket(store, 'STORM-2', { status: 'done' }, USER);
    expect(getTicketDetail(store, 'STORM-2', new Map()).conclusion).toMatchObject({ content: null, pending: true });
    expect(askConclusion(store, 'STORM-1')).toMatchObject({ content: null, pending: true });
    expect(conclusionsToWrite(store, new Map()).map((due) => due.ticketId)).toEqual(['STORM-1']);
  });

  test('upgrades a version 35 database, whose side questions open threads of their own', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v35.sql'), 'utf8'));
    old.run('PRAGMA user_version = 35');
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'review', 'normal', 'Fix', 'user', '2026-01-01T00:00:00Z',
                     '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO events (id, ticket_id, kind, title, author, created_at)
             VALUES (1, 'STORM-1', 'aside', 'Why this fix?', 'user', '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO asides (event_id, session_id, answer, asking) VALUES (1, 'latest', 'Because.', 0)`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(listEvents(store, 'STORM-1')[0]?.aside).toEqual({
      sessionId: 'latest',
      answer: 'Because.',
      error: null,
      asking: false,
      follows: null,
    });
    const followUp = followUpAside(store, 1, { title: 'Since when?' });
    expect(followUp.aside).toMatchObject({ sessionId: 'latest', follows: 1 });
    expect(pendingAsides(store)).toMatchObject([{ eventId: followUp.id, followUp: true }]);
  });

  test('turns the versions chosen in a version 36 database into their family', () => {
    const home = tempDir();
    const old = new Database(join(home, 'stripbay.db'), { create: true });
    old.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v36.sql'), 'utf8'));
    old.run('PRAGMA user_version = 36');
    old.run(`INSERT INTO agent_presets (model, effort) VALUES ('claude-opus-4-8', 'high')`);
    old.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
             VALUES ('storm', 'STORM', 'STORM', '#000000', 2, '2026-01-01T00:00:00Z')`);
    old.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, created_by, created_at, updated_at,
                                  pending_agent, start_at)
             VALUES ('STORM-1', 'storm', 1, 'bug', 'todo', 'normal', 't', 'user', '2026-01-01T00:00:00Z',
                     '2026-01-01T00:00:00Z', '{"model":"claude-sonnet-5-5","effort":"low"}', '2026-01-02T00:00:00Z')`);
    old.close();

    const store = openStore(home);
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(agentPresets(store)).toEqual([
      { model: 'opus', effort: 'high' },
      { model: 'opus', effort: 'xhigh' },
      { model: 'fable', effort: 'high' },
    ]);
    expect(getTicket(store, 'STORM-1').pendingAgent).toEqual({ model: 'sonnet', effort: 'low' });
  });

  test.concurrent.each([1, 2, 3] as const)(
    'is applied once when several processes open a version %i database at once',
    async (version) => {
      const home = oldDatabase(version);
      const results = await Promise.all(Array.from({ length: 8 }, () => runCli(home, ['list'])));
      expect(results.map((result) => result.stderr).filter(Boolean)).toEqual([]);
      expect(results.every((result) => result.stdout.includes('STORM-1'))).toBe(true);
      expect(openStore(home).db.query<{ n: number }, []>('SELECT count(*) AS n FROM tickets').get()?.n).toBe(1);
    },
    30_000,
  );
});

function userVersion(store: Store): number | undefined {
  return store.db.query<{ user_version: number }, []>('PRAGMA user_version').get()?.user_version;
}
