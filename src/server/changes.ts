import type { Database } from 'bun:sqlite';

// Tells stream listeners when the database changed, whoever wrote to it.
export interface ChangeHub {
  subscribe(listener: () => void): () => void;
  notify(): void;
  stop(): void;
}

// `PRAGMA data_version` changes when another connection (a CLI process) commits. The server's own
// writes do not change it for this connection, so routes call notify() after them.
export function watchChanges(db: Database, intervalMs = 700): ChangeHub {
  const listeners = new Set<() => void>();
  let version = dataVersion(db);
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const timer = setInterval(() => {
    const current = dataVersion(db);
    if (current === version) return;
    version = current;
    notify();
  }, intervalMs);
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify,
    stop: () => clearInterval(timer),
  };
}

function dataVersion(db: Database): number {
  return db.query<{ data_version: number }, []>('PRAGMA data_version').get()?.data_version ?? 0;
}
