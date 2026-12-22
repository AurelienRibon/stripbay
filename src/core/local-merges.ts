import { STRIPBAY, type Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { insertEvent } from './events';
import { isAtRest, REST_MS } from './launched';
import type { LiveMap } from './live';
import { localMergedTitle, localNotMergedTitle } from './pr-rules';
import { recordJournal } from './stripbay-journal';
import { journalTidied, type Tidied } from './tidy';
import type { JournalKind, LocalMerge } from './types';

// The branches Stripbay merges into the default branch on this machine, in a repository it opens no pull request
// for (git/target.ts): the delivery of a ticket there, as a pull request is on GitHub. `stripbay done` hands one
// over, the owner's approval lets it go in, the server merges it (server/local-merges.ts) then tidies up after it.

// What `stripbay done` hands over: the branch, and the commit its merge is to make.
export interface LocalDelivery {
  root: string; // the main checkout of the repository
  branch: string;
  base: string; // main
  subject: string;
  body: string;
}

// A merge the owner approved, for the server to make.
export interface LocalMergeToMake extends LocalDelivery {
  ticketId: string;
}

// A merge made, for the server to tidy up after: the worktree and the branch it left.
export interface LocalMergeToTidy {
  ticketId: string;
  root: string;
  branch: string;
  head: string; // the last commit the merge took: a branch that moved since keeps its commits
}

// The ticket's last delivery replaces the one before. Delivered again after a merge, it is new work: it waits for
// the owner's approval again. Runs inside the caller's transaction.
export function recordLocalDelivery(store: Store, ticketId: string, delivery: LocalDelivery, at: string): void {
  const { root, branch, base, subject, body } = delivery;
  store.db
    .query(
      `INSERT INTO local_merges (ticket_id, root, branch, base, subject, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (ticket_id) DO UPDATE SET root = excluded.root, branch = excluded.branch, base = excluded.base,
         subject = excluded.subject, body = excluded.body,
         approved_at = CASE WHEN merged_at IS NULL THEN approved_at END,
         merged_head = NULL, merge_commit = NULL, merged_at = NULL, tidied_at = NULL`,
    )
    .run(ticketId, root, branch, base, subject, body, at);
}

// The ticket is delivered by a pull request now: its repository got a host since. A merge made stays told. Runs inside
// the caller's transaction.
export function dropLocalDelivery(store: Store, ticketId: string): void {
  store.db.query('DELETE FROM local_merges WHERE ticket_id = ? AND merged_at IS NULL').run(ticketId);
}

export function localMergeOf(store: Store, ticketId: string): LocalMerge | null {
  const row = store.db.query<Row, [string]>('SELECT * FROM local_merges WHERE ticket_id = ?').get(ticketId);
  return row ? toLocalMerge(row) : null;
}

// As for its pull requests (setPrApproval): `approvedAt` null withdraws it. Runs inside the caller's transaction.
export function setLocalApproval(store: Store, ticketId: string, approvedAt: string | null): void {
  store.db
    .query(
      `UPDATE local_merges SET approved_at = ?,
         blocker = CASE WHEN ? IS NULL THEN NULL ELSE blocker END,
         fixing_since = CASE WHEN ? IS NULL THEN NULL ELSE fixing_since END
       WHERE ticket_id = ? AND merged_at IS NULL`,
    )
    .run(approvedAt, approvedAt, approvedAt, ticketId);
}

// The approved merges not made yet, of tickets that are not dropped. `ticketId` narrows them to that ticket's.
export function localMergesToMake(store: Store, ticketId: string | null = null): LocalMergeToMake[] {
  return store.db
    .query<Row & { ticket_id: string }, [string | null, string | null]>(
      `SELECT m.* FROM local_merges m JOIN tickets t ON t.id = m.ticket_id
       WHERE m.approved_at IS NOT NULL AND m.merged_at IS NULL AND t.status != 'dropped'
         AND (? IS NULL OR m.ticket_id = ?)
       ORDER BY m.approved_at`,
    )
    .all(ticketId, ticketId)
    .map((row) => ({
      ticketId: row.ticket_id,
      root: row.root,
      branch: row.branch,
      base: row.base,
      subject: row.subject,
      body: row.body,
    }));
}

// The merge is made: journaled on the ticket, which tells the agent listening on it.
export function markLocalMerged(
  store: Store,
  merge: LocalMergeToMake,
  head: string,
  commit: string | null,
  at: string,
): void {
  store.db
    .query(
      `UPDATE local_merges SET merged_head = ?, merge_commit = ?, merged_at = ?, blocker = NULL, fixing_since = NULL
       WHERE ticket_id = ?`,
    )
    .run(head, commit, at, merge.ticketId);
  journal(store, merge.ticketId, localMergedTitle(merge.branch, merge.base, commit), 'action', at);
}

// Why the merge was not made, journaled once per reason: a problem, for the agent to repair. Returns whether it
// is a new reason.
export function blockLocalMerge(store: Store, merge: LocalMergeToMake, why: string, at: string): boolean {
  const { changes } = store.db
    .query('UPDATE local_merges SET blocker = ?, fixing_since = NULL WHERE ticket_id = ? AND blocker IS NOT ?')
    .run(why, merge.ticketId, why);
  if (changes) journal(store, merge.ticketId, localNotMergedTitle(merge.branch, merge.base, why), 'problem', at);
  return changes > 0;
}

// An agent was told what keeps its branch from merging: it is on it, once. Runs inside the caller's transaction.
export function noteLocalFixing(store: Store, ticketId: string, caller: Caller, at: string): void {
  const merge = localMergeOf(store, ticketId);
  if (!merge?.blocker || merge.fixingSince) return;
  store.db.query('UPDATE local_merges SET fixing_since = ? WHERE ticket_id = ?').run(at, ticketId);
  const title = `Fixing the merge of ${merge.branch} into ${merge.base}: ${merge.blocker}`;
  insertEvent(store, ticketId, { kind: 'system', title, body: '' }, caller, at);
}

// The last commit of the ticket's branch its last merge took, when one was made.
export function localMergedHead(store: Store, ticketId: string): string | null {
  return (
    store.db
      .query<{ merged_head: string | null }, [string]>('SELECT merged_head FROM local_merges WHERE ticket_id = ?')
      .get(ticketId)?.merged_head ?? null
  );
}

// The merges made that nobody tidied up after, once their work is at rest, as for pull requests (core/tidy.ts):
// the ticket closed, with nothing journaled for a while, and the sessions that worked on it gone or idle since as
// long.
export function localMergesToTidy(store: Store, live: LiveMap, now: number = Date.now()): LocalMergeToTidy[] {
  const restingSince = new Date(now - REST_MS).toISOString();
  return store.db
    .query<{ ticket_id: string; root: string; branch: string; merged_head: string }, [string]>(
      `SELECT m.ticket_id, m.root, m.branch, m.merged_head FROM local_merges m JOIN tickets t ON t.id = m.ticket_id
       WHERE m.merged_at IS NOT NULL AND m.tidied_at IS NULL AND t.status IN ('done', 'dropped')
         AND NOT EXISTS (SELECT 1 FROM events e WHERE e.ticket_id = t.id AND e.created_at >= ?)
       ORDER BY m.merged_at`,
    )
    .all(restingSince)
    .filter((row) => sessionsOf(store, row.ticket_id).every((id) => isAtRest(live.get(id), restingSince)))
    .map((row) => ({ ticketId: row.ticket_id, root: row.root, branch: row.branch, head: row.merged_head }));
}

// Nothing is tried twice. What was removed, and what stays and why, is journaled on the ticket and in Stripbay's
// journal: a merge that left nothing here says nothing.
export function markLocalTidied(store: Store, merge: LocalMergeToTidy, tidied: Tidied): void {
  writeTx(store, () => {
    const at = nowIso();
    store.db.query('UPDATE local_merges SET tidied_at = ? WHERE ticket_id = ?').run(at, merge.ticketId);
    journalTidied(store, `the merge of ${merge.branch}`, [merge.ticketId], tidied, '', at);
  });
}

interface Row {
  root: string;
  branch: string;
  base: string;
  subject: string;
  body: string;
  approved_at: string | null;
  blocker: string | null;
  fixing_since: string | null;
  merge_commit: string | null;
  merged_at: string | null;
}

// On the ticket, which its agent's claim reads, and in Stripbay's journal.
function journal(store: Store, ticketId: string, title: string, kind: JournalKind, at: string): void {
  insertEvent(store, ticketId, { kind: 'system', title, body: '' }, STRIPBAY, at);
  recordJournal(store, { source: 'prs', kind, title, ticketId }, at);
}

function sessionsOf(store: Store, ticketId: string): string[] {
  return store.db
    .query<{ session_id: string }, [string]>('SELECT DISTINCT session_id FROM sessions WHERE ticket_id = ?')
    .all(ticketId)
    .map((row) => row.session_id);
}

function toLocalMerge(row: Row): LocalMerge {
  return {
    branch: row.branch,
    base: row.base,
    approved: row.approved_at !== null,
    blocker: row.blocker,
    fixingSince: row.fixing_since,
    mergedAt: row.merged_at,
    mergeCommit: row.merge_commit,
  };
}
