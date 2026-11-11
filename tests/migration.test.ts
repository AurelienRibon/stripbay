import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openStore } from '../src/core/db';
import { getTicket } from '../src/core/tickets';
import { runCli, tempDir } from './helpers';

// A database as created by the first release (schema version 1), with a ticket in doing.
function oldDatabase(): string {
  const home = tempDir();
  const db = new Database(join(home, 'docket.db'), { create: true });
  db.run('PRAGMA journal_mode = WAL');
  db.run(readFileSync(join(import.meta.dir, 'fixtures/schema-v1.sql'), 'utf8'));
  db.run('PRAGMA user_version = 1');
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
    const store = openStore(oldDatabase());
    expect(store.db.query<{ user_version: number }, []>('PRAGMA user_version').get()?.user_version).toBe(2);
    expect(getTicket(store, 'STOIC-1')).toMatchObject({ title: 'Old ticket', status: 'doing', branch: 'fix/old' });
    const row = store.db.query<{ claimed_session: string }, []>('SELECT claimed_session FROM tickets').get();
    expect(row?.claimed_session).toBe('latest');
  });

  test('is applied once when several processes open the old database at the same moment', async () => {
    const home = oldDatabase();
    const results = await Promise.all(Array.from({ length: 8 }, () => runCli(home, ['list'])));
    expect(results.map((result) => result.stderr).filter(Boolean)).toEqual([]);
    expect(results.every((result) => result.stdout.includes('STOIC-1'))).toBe(true);
    expect(openStore(home).db.query<{ n: number }, []>('SELECT count(*) AS n FROM tickets').get()?.n).toBe(1);
  }, 30_000);
});
