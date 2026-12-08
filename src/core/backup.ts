import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Store } from './db';
import { failureDetail, recordJournal } from './stripbay-journal';

// Daily snapshots of the database in $STRIPBAY_HOME/backups, the 7 most recent kept.

const KEEP = 7;
export const BACKUP_EVERY_MS = 60 * 60 * 1000;
const BACKUP_NAME = /^stripbay-\d{4}-\d{2}-\d{2}\.db$/;

// Backs up now, then checks every hour, so a server running for days (or waking from sleep) still
// writes one snapshot a day. Returns a function that stops the checks.
export function scheduleBackups(store: Store, onRun: () => void = () => {}): () => void {
  const run = () => {
    try {
      const path = backupToday(store);
      if (path)
        recordJournal(store, { source: 'backup', kind: 'action', title: 'Backed up the database', detail: path });
    } catch (error) {
      recordJournal(store, { source: 'backup', kind: 'problem', title: 'Backup failed', detail: failureDetail(error) });
    }
    onRun();
  };
  run();
  const timer = setInterval(run, BACKUP_EVERY_MS);
  return () => clearInterval(timer);
}

// Writes today's snapshot unless it exists, then prunes old ones. Returns the path written, or null.
export function backupToday(store: Store, now: Date = new Date()): string | null {
  const dir = join(store.home, 'backups');
  const path = join(dir, `stripbay-${localDate(now)}.db`);
  if (existsSync(path)) return null;
  mkdirSync(dir, { recursive: true });
  // VACUUM INTO writes a consistent copy even while other processes write. Through a temporary name,
  // so an interrupted copy is never taken for today's backup.
  const partial = `${path}.partial`;
  rmSync(partial, { force: true });
  store.db.run('VACUUM INTO ?', [partial]);
  renameSync(partial, path);
  prune(dir);
  return path;
}

function prune(dir: string): void {
  const backups = readdirSync(dir)
    .filter((name) => BACKUP_NAME.test(name))
    .sort()
    .reverse();
  for (const name of backups.slice(KEEP)) rmSync(join(dir, name));
}

function localDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
