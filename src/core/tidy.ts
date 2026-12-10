import { getApp } from './apps';
import { STRIPBAY } from './context';
import { nowIso, writeTx, type Store } from './db';
import { recordJournal } from './stripbay-journal';
import { insertEvent } from './events';
import { isAtRest, REST_MS } from './launched';
import type { LiveMap } from './live';
import type { PrRef } from './pr-rules';
import { getTicket } from './tickets';
import type { JournalKind } from './types';

// Once the work of a pull request is over, what it left on this machine goes: its worktree, its branch, and
// the branch on origin. Stripbay does it when everybody is done with them, never by force (server/tidy.ts).

// A pull request to tidy up after.
export interface PrToTidy {
  url: string;
  merged: boolean; // false for one closed without merging: its branches stay, it can be reopened
  head: string | null; // null when GitHub was not read since it had one
  headBranch: string | null;
  ticketIds: string[];
  folders: string[]; // where the apps of its tickets live on this machine
}

// What became of what the pull request left, in each repository.
export interface Tidied {
  removed: string[]; // "the worktree /x/.claude/worktrees/bay-12", "the branch bay-12"
  kept: string[]; // why something stays: "uncommitted changes in /x/.claude/worktrees/bay-12"
}

// The pull requests merged or closed that nobody tidied up after, once their work is at rest: every ticket
// they cover is closed, with nothing journaled for a while, and the sessions that worked on them are gone or
// sit idle since as long. An agent told of a merge has had the time to stop its preview.
export function prsToTidy(store: Store, live: LiveMap, now: number = Date.now()): PrToTidy[] {
  const restingSince = new Date(now - REST_MS).toISOString();
  return settledPrs(store, restingSince)
    .map((row) => ({ row, ticketIds: ticketsOf(store, row.url) }))
    .filter(({ ticketIds }) => sessionsOf(store, ticketIds).every((id) => isAtRest(live.get(id), restingSince)))
    .map(({ row, ticketIds }) => ({
      url: row.url,
      merged: row.state === 'merged',
      head: row.head,
      headBranch: row.head_branch,
      ticketIds,
      folders: [...new Set(ticketIds.flatMap((id) => getApp(store, getTicket(store, id).app).paths))],
    }));
}

// What GitHub says the pull request merges, read for one Stripbay knew before it kept that.
export function saveHead(store: Store, url: string, head: string, headBranch: string): void {
  store.db.query('UPDATE pull_requests SET head = ?, head_branch = ? WHERE url = ?').run(head, headBranch, url);
}

// Nothing is tried twice. What was removed, and what stays and why, is journaled on the tickets, and in Stripbay's
// journal about the first of them: one that left nothing here says nothing.
export function markTidied(store: Store, pr: PrRef, ticketIds: string[], tidied: Tidied): void {
  writeTx(store, () => {
    const at = nowIso();
    store.db.query('UPDATE pull_requests SET tidied_at = ? WHERE url = ?').run(at, pr.url);
    journalTidied(store, `PR #${pr.number}`, ticketIds, tidied, pr.url, at);
  });
}

// "Tidied up after PR #12: removed ...": what was removed is done; what stays is a problem, for whoever wants it
// gone. `after` names the work that is over. Runs inside the caller's transaction.
export function journalTidied(
  store: Store,
  after: string,
  ticketIds: string[],
  { removed, kept }: Tidied,
  body: string,
  at: string,
): void {
  const done = removed.length ? [`Tidied up after ${after}: removed ${removed.join(', ')}`] : [];
  const news: { kind: JournalKind; title: string }[] = [
    ...done.map((title) => ({ kind: 'action' as const, title })),
    ...kept.map((why) => ({ kind: 'problem' as const, title: `Not tidied up after ${after}: ${why}` })),
  ];
  for (const { kind, title } of news) {
    for (const id of ticketIds) insertEvent(store, id, { kind: 'system', title, body }, STRIPBAY, at);
    recordJournal(store, { source: 'tidy', kind, title, detail: body, ticketId: ticketIds[0] }, at);
  }
}

interface SettledRow {
  url: string;
  state: 'merged' | 'closed';
  head: string | null;
  head_branch: string | null;
}

function settledPrs(store: Store, restingSince: string): SettledRow[] {
  return store.db
    .query<SettledRow, [string]>(
      `SELECT p.url, p.state, p.head, p.head_branch FROM pull_requests p
       WHERE p.state IN ('merged', 'closed') AND p.tidied_at IS NULL
         AND EXISTS (SELECT 1 FROM ticket_prs l WHERE l.pr_url = p.url)
         AND NOT EXISTS (
           SELECT 1 FROM ticket_prs l JOIN tickets t ON t.id = l.ticket_id
           WHERE l.pr_url = p.url AND (
             t.status NOT IN ('done', 'dropped')
             OR EXISTS (SELECT 1 FROM events e WHERE e.ticket_id = t.id AND e.created_at >= ?)))
       ORDER BY p.created_at, p.url`,
    )
    .all(restingSince);
}

function ticketsOf(store: Store, url: string): string[] {
  return store.db
    .query<{ ticket_id: string }, [string]>('SELECT ticket_id FROM ticket_prs WHERE pr_url = ? ORDER BY created_at')
    .all(url)
    .map((row) => row.ticket_id);
}

function sessionsOf(store: Store, ticketIds: string[]): string[] {
  return store.db
    .query<{ session_id: string }, [string]>(
      'SELECT DISTINCT session_id FROM sessions WHERE ticket_id IN (SELECT value FROM json_each(?))',
    )
    .all(JSON.stringify(ticketIds))
    .map((row) => row.session_id);
}
