import type { Store } from './db';
import { StripbayError } from './errors';
import { parseThreadRef, threadRef } from './pr-rules';
import type { PrThread, PrThreadComment, ReviewThread } from './types';

// The review threads of the pull requests, as the server last read them on GitHub. Each keeps a short name of
// its own (t41) that agents resolve it by.

// Stores the threads GitHub has on the pull request, and forgets those it has no more (their comment was
// deleted). Runs inside the caller's transaction.
export function saveThreads(store: Store, url: string, threads: PrThread[]): void {
  const upsert = store.db.query(
    `INSERT INTO pr_threads (pr_url, node_id, path, line, resolved, comments) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (node_id) DO UPDATE SET path = excluded.path, line = excluded.line, resolved = excluded.resolved,
       comments = excluded.comments`,
  );
  for (const thread of threads) {
    upsert.run(url, thread.id, thread.path, thread.line, thread.resolved ? 1 : 0, JSON.stringify(thread.comments));
  }
  store.db
    .query('DELETE FROM pr_threads WHERE pr_url = ? AND node_id NOT IN (SELECT value FROM json_each(?))')
    .run(url, JSON.stringify(threads.map((thread) => thread.id)));
}

// Every thread of the pull request, oldest first.
export function prThreads(store: Store, url: string): ReviewThread[] {
  return store.db
    .query<ThreadRow, [string]>('SELECT * FROM pr_threads WHERE pr_url = ? ORDER BY id')
    .all(url)
    .map(toThread);
}

// The threads still to resolve on the pull requests of the ticket that are not merged or closed.
export function openThreads(store: Store, ticketId: string): ReviewThread[] {
  return store.db
    .query<ThreadRow, [string]>(
      `SELECT h.* FROM pr_threads h JOIN ticket_prs l ON l.pr_url = h.pr_url JOIN pull_requests p ON p.url = h.pr_url
       WHERE l.ticket_id = ? AND h.resolved = 0 AND p.state NOT IN ('merged', 'closed') ORDER BY h.id`,
    )
    .all(ticketId)
    .map(toThread);
}

// The thread an agent names ("t41").
export function getThread(store: Store, ref: string): ReviewThread {
  const id = parseThreadRef(ref);
  const row = id === null ? null : store.db.query<ThreadRow, [number]>('SELECT * FROM pr_threads WHERE id = ?').get(id);
  if (!row) throw new StripbayError('not_found', `No review thread ${ref}: stripbay show <id> lists those of a ticket`);
  return toThread(row);
}

export function markThreadResolved(store: Store, ref: string): void {
  store.db.query('UPDATE pr_threads SET resolved = 1 WHERE id = ?').run(parseThreadRef(ref));
}

interface ThreadRow {
  id: number;
  pr_url: string;
  node_id: string;
  path: string;
  line: number | null;
  resolved: number; // 0 or 1
  comments: string;
}

function toThread(row: ThreadRow): ReviewThread {
  const comments: PrThreadComment[] = JSON.parse(row.comments);
  return {
    ref: threadRef(row.id),
    prUrl: row.pr_url,
    id: row.node_id,
    path: row.path,
    line: row.line,
    resolved: row.resolved === 1,
    comments,
  };
}
