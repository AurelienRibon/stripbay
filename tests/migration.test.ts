import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getApp } from '../src/core/apps';
import { openStore, type Store } from '../src/core/db';
import { getTicket } from '../src/core/tickets';
import { runCli, tempDir } from './helpers';

const CURRENT_VERSION = 3;

// A database as created by an older release, with a ticket in doing.
function oldDatabase(version: 1 | 2): string {
  const home = tempDir();
  const db = new Database(join(home, 'docket.db'), { create: true });
  db.run('PRAGMA journal_mode = WAL');
  db.run(readFileSync(join(import.meta.dir, `fixtures/schema-v${version}.sql`), 'utf8'));
  db.run(`PRAGMA user_version = ${version}`);
  db.run(`INSERT INTO apps (key, name, prefix, color, next_seq, created_at)
          VALUES ('stoic', 'STOIC', 'STOIC', '#000000', 2, '2026-01-01T00:00:00Z')`);
  db.run(`INSERT INTO tickets (id, app, seq, type, status, priority, title, branch, created_by, created_at, updated_at)
          VALUES ('STOIC-1', 'stoic', 1, 'bug', 'doing', 'high', 'Old ticket', 'fix/old', 'user',
                  '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
  for (const [session, seen] of [
    ['first', '2026-01-01T10:00:00Z'],
    ['latest', '2026-01-02T10:00:00Z'],
  ]) {
    db.run(
      `INSERT INTO sessions (ticket_id, session_id, cwd, first_seen_at, last_seen_at) VALUES ('STOIC-1', ?, '/x', ?, ?)`,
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
    expect(getTicket(store, 'STOIC-1')).toMatchObject({ title: 'Old ticket', status: 'doing', branch: 'fix/old' });
    const row = store.db.query<{ claimed_session: string }, []>('SELECT claimed_session FROM tickets').get();
    expect(row?.claimed_session).toBe('latest');
  });

  test('keeps the data of a version 2 database and makes its apps public', () => {
    const store = openStore(oldDatabase(2));
    expect(userVersion(store)).toBe(CURRENT_VERSION);
    expect(getApp(store, 'stoic')).toMatchObject({ name: 'STOIC', private: false });
    expect(getTicket(store, 'STOIC-1')).toMatchObject({ title: 'Old ticket', status: 'doing', branch: 'fix/old' });
  });

  test.each([1, 2] as const)(
    'is applied once when several processes open a version %i database at once',
    async (version) => {
      const home = oldDatabase(version);
      const results = await Promise.all(Array.from({ length: 8 }, () => runCli(home, ['list'])));
      expect(results.map((result) => result.stderr).filter(Boolean)).toEqual([]);
      expect(results.every((result) => result.stdout.includes('STOIC-1'))).toBe(true);
      expect(openStore(home).db.query<{ n: number }, []>('SELECT count(*) AS n FROM tickets').get()?.n).toBe(1);
    },
    30_000,
  );
});

function userVersion(store: Store): number | undefined {
  return store.db.query<{ user_version: number }, []>('PRAGMA user_version').get()?.user_version;
}
