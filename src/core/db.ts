import { Database, SQLiteError } from 'bun:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { docketHome } from './config';

// Everything the core library needs: the database and the data dir holding artifact files.
export interface Store {
  db: Database;
  home: string;
}

const SCHEMA_VERSION = 1;
const WAL_ATTEMPTS = 20;

export function openStore(home: string = docketHome()): Store {
  mkdirSync(home, { recursive: true });
  const db = new Database(join(home, 'docket.db'), { create: true, strict: true });
  db.run('PRAGMA busy_timeout = 5000');
  enableWal(db);
  db.run('PRAGMA foreign_keys = ON');
  migrate(db);
  return { db, home };
}

// BEGIN IMMEDIATE takes the write lock up front, so concurrent processes serialize instead of failing
// on a read-to-write upgrade. Nested calls become savepoints.
export function writeTx<T>(store: Store, fn: () => T): T {
  return store.db.transaction(fn).immediate();
}

export function nowIso(): string {
  return new Date().toISOString();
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

function migrate(db: Database): void {
  if (schemaVersion(db) >= SCHEMA_VERSION) return;
  const schema = readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8');
  db.transaction(() => {
    db.run(schema);
    db.run(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }).immediate();
}

function schemaVersion(db: Database): number {
  return db.query<{ user_version: number }, []>('PRAGMA user_version').get()?.user_version ?? 0;
}
