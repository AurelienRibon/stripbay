import type { Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { insertEvent } from './events';
import { isListening } from './listeners';
import { noteLocalFixing } from './local-merges';
import { isCiRed, parsePrUrl, whatToFix, type PrRef } from './pr-rules';
import { saveThreads } from './pr-threads';
import { recordAgent } from './sessions';
import type {
  PrCheck,
  PrChecks,
  PrFeedback,
  PrLink,
  PrMergeable,
  PrReadState,
  PrReview,
  PrState,
  PrThread,
  PullRequest,
} from './types';

// Pull requests and their links to tickets: several PRs per ticket, several tickets per PR.
// The state columns are written by the server's sync (pr-sync.ts), everything here is local.

// What GitHub says of a pull request.
export interface PrSnapshot {
  title: string;
  state: PrReadState;
  checks: PrChecks;
  review: PrReview;
  mergeable: PrMergeable;
  head: string; // sha of the last commit
  headBranch: string; // the branch it merges
  mergeCommit: string | null; // sha of the commit its merge made on the base branch, null until merged
  failedChecks: PrCheck[]; // on that commit
  feedback: PrFeedback[]; // the latest reviews, then the latest comments of the conversation
  threads: PrThread[]; // its review threads, resolved or not
}

// SQL condition on a ticket `t`: it is approved but one of its pull requests, or its branch where there is no
// GitHub, could not be merged, and no agent is fixing it: the owner has to step in.
export const MERGE_BLOCKED_SQL = `(EXISTS (SELECT 1 FROM ticket_prs l JOIN pull_requests p ON p.url = l.pr_url
  WHERE l.ticket_id = t.id AND l.approved_at IS NOT NULL AND p.merge_blocker IS NOT NULL
    AND p.fixing_since IS NULL)
  OR EXISTS (SELECT 1 FROM local_merges m WHERE m.ticket_id = t.id AND m.approved_at IS NOT NULL
    AND m.merged_at IS NULL AND m.blocker IS NOT NULL AND m.fixing_since IS NULL))`;

// Links the pull request to the ticket and journals it. Does nothing when it is already linked.
// Runs inside the caller's transaction.
export function linkPr(store: Store, ticketId: string, url: string, caller: Caller, at: string): void {
  const pr = requirePrRef(url);
  recordAgent(store, ticketId, caller, at);
  store.db.query('INSERT OR IGNORE INTO pull_requests (url, created_at) VALUES (?, ?)').run(pr.url, at);
  const { changes } = store.db
    .query('INSERT OR IGNORE INTO ticket_prs (ticket_id, pr_url, created_at) VALUES (?, ?, ?)')
    .run(ticketId, pr.url, at);
  if (changes)
    insertEvent(store, ticketId, { kind: 'system', title: `Linked PR #${pr.number}`, body: pr.url }, caller, at);
}

// Runs inside the caller's transaction.
export function unlinkPr(store: Store, ticketId: string, url: string, caller: Caller, at: string): void {
  const pr = requirePrRef(url);
  const { changes } = store.db.query('DELETE FROM ticket_prs WHERE ticket_id = ? AND pr_url = ?').run(ticketId, pr.url);
  if (!changes) throw new StripbayError('not_found', `${ticketId} is not linked to ${pr.url}`);
  recordAgent(store, ticketId, caller, at);
  insertEvent(store, ticketId, { kind: 'system', title: `Unlinked PR #${pr.number}`, body: pr.url }, caller, at);
  dropOrphanPrs(store);
}

export function requirePrRef(url: string): PrRef {
  const pr = parsePrUrl(url);
  if (pr) return pr;
  throw new StripbayError(
    'invalid',
    `Invalid PR URL "${url}": expected https://github.com/<owner>/<repo>/pull/<number>, ` +
      'or https://gitlab.com/<group>/<project>/-/merge_requests/<number>',
  );
}

// Pull requests of each given ticket, oldest link first.
export function prsByTicket(store: Store, ticketIds: string[]): Map<string, PullRequest[]> {
  const rows = store.db
    .query<PrRow & { ticket_id: string }, [string]>(
      `SELECT l.ticket_id, p.* FROM ticket_prs l JOIN pull_requests p ON p.url = l.pr_url
       WHERE l.ticket_id IN (SELECT value FROM json_each(?)) ORDER BY l.created_at, l.rowid`,
    )
    .all(JSON.stringify(ticketIds));
  const links = linksByPr(store, [...new Set(rows.map((row) => row.url))]);
  const byTicket = new Map<string, PullRequest[]>();
  for (const row of rows) {
    const pr = toPullRequest(row, links.get(row.url) ?? []);
    if (pr) byTicket.set(row.ticket_id, [...(byTicket.get(row.ticket_id) ?? []), pr]);
  }
  return byTicket;
}

export function ticketPrs(store: Store, ticketId: string): PullRequest[] {
  return prsByTicket(store, [ticketId]).get(ticketId) ?? [];
}

export function getPr(store: Store, url: string): PullRequest | null {
  const row = store.db.query<PrRow, [string]>('SELECT * FROM pull_requests WHERE url = ?').get(url);
  return row ? toPullRequest(row, linksByPr(store, [url]).get(url) ?? []) : null;
}

// The owner's approval covers the pull requests linked at that moment: one linked later is not merged
// without him. `approvedAt` null withdraws it (the ticket left done). Runs inside the caller's transaction.
export function setPrApproval(store: Store, ticketId: string, approvedAt: string | null): void {
  store.db.query('UPDATE ticket_prs SET approved_at = ? WHERE ticket_id = ?').run(approvedAt, ticketId);
  if (approvedAt !== null) return;
  store.db
    .query(
      `UPDATE pull_requests SET merge_blocker = NULL, fixing_since = NULL
       WHERE url IN (SELECT pr_url FROM ticket_prs WHERE ticket_id = ?)`,
    )
    .run(ticketId);
}

// Stripbay merges a pull request once every ticket it covers is approved, and never when one of them
// belongs to an app whose owner merges by hand. Dropped tickets have no say.
export function stripbayMayMerge(store: Store, url: string): boolean {
  const row = store.db
    .query<{ links: number; refusing: number | null }, [string]>(
      `SELECT count(*) AS links, sum(l.approved_at IS NULL OR a.manual_merge = 1) AS refusing
       FROM ticket_prs l JOIN tickets t ON t.id = l.ticket_id JOIN apps a ON a.key = t.app
       WHERE l.pr_url = ? AND t.status != 'dropped'`,
    )
    .get(url);
  return row !== null && row.links > 0 && !row.refusing;
}

// The ticket is approved and Stripbay still has one of its pull requests to merge: an open one that
// no app merged by hand keeps out of its reach. Or its branch, where there is no GitHub.
export function hasPendingMerge(store: Store, ticketId: string): boolean {
  const row = store.db
    .query<{ n: number }, [string]>(
      `SELECT (SELECT count(*) FROM ticket_prs l JOIN pull_requests p ON p.url = l.pr_url
         WHERE l.ticket_id = ?1 AND l.approved_at IS NOT NULL AND p.state NOT IN ('merged', 'closed')
           AND NOT EXISTS (
             SELECT 1 FROM ticket_prs o JOIN tickets t ON t.id = o.ticket_id JOIN apps a ON a.key = t.app
             WHERE o.pr_url = l.pr_url AND a.manual_merge = 1 AND t.status != 'dropped'))
       + (SELECT count(*) FROM local_merges WHERE ticket_id = ?1 AND approved_at IS NOT NULL AND merged_at IS NULL)
       AS n`,
    )
    .get(ticketId);
  return (row?.n ?? 0) > 0;
}

// The last commit of each pull request of the ticket that is merged, when GitHub was read since it had one.
export function mergedHeads(store: Store, ticketId: string): Set<string> {
  const rows = store.db
    .query<{ head: string }, [string]>(
      `SELECT p.head FROM ticket_prs l JOIN pull_requests p ON p.url = l.pr_url
       WHERE l.ticket_id = ? AND p.state = 'merged' AND p.head IS NOT NULL`,
    )
    .all(ticketId);
  return new Set(rows.map((row) => row.head));
}

// The pull requests of the ticket still open that only dropped tickets cover: nobody needs them anymore.
export function prsToClose(store: Store, ticketId: string): string[] {
  return store.db
    .query<{ url: string }, [string]>(
      `SELECT p.url FROM ticket_prs l JOIN pull_requests p ON p.url = l.pr_url
       WHERE l.ticket_id = ? AND p.state NOT IN ('merged', 'closed') AND NOT EXISTS (
         SELECT 1 FROM ticket_prs o JOIN tickets t ON t.id = o.ticket_id
         WHERE o.pr_url = l.pr_url AND t.status != 'dropped')
       ORDER BY l.created_at, l.rowid`,
    )
    .all(ticketId)
    .map((row) => row.url);
}

// Pull requests whose state may still matter: those of open tickets, those approved tickets wait on, and those
// an agent listens for, merged by hand maybe. A merged one never changes again.
export function prsToWatch(store: Store): string[] {
  const watched = store.db
    .query<{ url: string }, []>(
      `SELECT p.url FROM pull_requests p WHERE p.state != 'merged' AND EXISTS (
         SELECT 1 FROM ticket_prs l JOIN tickets t ON t.id = l.ticket_id WHERE l.pr_url = p.url
           AND (t.status NOT IN ('done', 'dropped') OR (l.approved_at IS NOT NULL AND p.state != 'closed')))`,
    )
    .all()
    .map((row) => row.url);
  return [...new Set([...watched, ...listenedPrs(store)])];
}

// A red CI an agent is fixing stays so until it is not red anymore: green, or running again after a push.
export function savePrSnapshot(store: Store, url: string, snapshot: PrSnapshot, at: string): void {
  const { title, state, checks, review, mergeable, head, headBranch } = snapshot;
  store.db
    .query(
      `UPDATE pull_requests SET title = ?, state = ?, checks = ?, review = ?, mergeable = ?, head = ?, head_branch = ?,
         ci_fixing_since = CASE WHEN ? = 'failing' THEN ci_fixing_since END,
         refreshed_at = ?, refresh_error = NULL WHERE url = ?`,
    )
    .run(title, state, checks, review, mergeable, head, headBranch, checks, at, url);
  saveThreads(store, url, snapshot.threads);
}

// The CI went red on another commit: an agent fixing the previous failure says so again for this one.
export function stopCiFixing(store: Store, url: string): void {
  store.db.query('UPDATE pull_requests SET ci_fixing_since = NULL WHERE url = ?').run(url);
}

// The last known state stays: it is only marked as possibly out of date.
export function saveRefreshError(store: Store, url: string, error: string): void {
  store.db.query('UPDATE pull_requests SET refresh_error = ? WHERE url = ?').run(error, url);
}

// Returns whether the blocker changed. An agent fixing the previous one is not fixing this one.
export function setMergeBlocker(store: Store, url: string, blocker: string | null): boolean {
  const { changes } = store.db
    .query('UPDATE pull_requests SET merge_blocker = ?, fixing_since = NULL WHERE url = ? AND merge_blocker IS NOT ?')
    .run(blocker, url, blocker);
  return changes > 0;
}

// An agent was told of the red CI of the ticket's pull requests, or of what keeps Stripbay from merging them or its
// branch: it is on it. The web UI shows it until that changes or goes, the timeline once.
export function noteFixing(store: Store, ticketId: string, caller: Caller): void {
  writeTx(store, () => {
    const at = nowIso();
    for (const pr of ticketPrs(store, ticketId)) {
      if (!startFixing(store, pr, at)) continue;
      const title = `Fixing PR #${pr.number}: ${whatToFix(pr)}`;
      insertEvent(store, ticketId, { kind: 'system', title, body: pr.url }, caller, at);
    }
    noteLocalFixing(store, ticketId, caller, at);
  });
}

// Whether that was journaled about the pull request already.
export function isReported(store: Store, url: string, key: string): boolean {
  return reportedKeys(store, url).includes(key);
}

// Remembers what was journaled about the pull request, by key. Returns the keys that were not yet.
export function markReported(store: Store, url: string, keys: string[]): Set<string> {
  const reported = reportedKeys(store, url);
  const fresh = new Set(keys.filter((key) => !reported.includes(key)));
  if (fresh.size) {
    store.db
      .query('UPDATE pull_requests SET reported = ? WHERE url = ?')
      .run(JSON.stringify([...reported, ...fresh]), url);
  }
  return fresh;
}

export function markMerged(store: Store, url: string): void {
  store.db
    .query(`UPDATE pull_requests SET state = 'merged', merge_blocker = NULL, fixing_since = NULL WHERE url = ?`)
    .run(url);
}

export function markClosed(store: Store, url: string): void {
  store.db
    .query(`UPDATE pull_requests SET state = 'closed', merge_blocker = NULL, fixing_since = NULL WHERE url = ?`)
    .run(url);
}

// Pull requests no ticket links to anymore (a ticket was deleted, a link removed).
export function dropOrphanPrs(store: Store): void {
  store.db.run('DELETE FROM pull_requests WHERE url NOT IN (SELECT pr_url FROM ticket_prs)');
}

// The pull requests still open of the tickets an agent listens on. In an app merged by hand, nothing else waits
// on that of an approved ticket.
function listenedPrs(store: Store): string[] {
  return store.db
    .query<{ url: string; listener_pid: number }, []>(
      `SELECT DISTINCT p.url, s.listener_pid FROM pull_requests p
       JOIN ticket_prs l ON l.pr_url = p.url JOIN sessions s ON s.ticket_id = l.ticket_id
       WHERE p.state NOT IN ('merged', 'closed') AND s.listener_pid IS NOT NULL`,
    )
    .all()
    .filter((row) => isListening(row.listener_pid))
    .map((row) => row.url);
}

function reportedKeys(store: Store, url: string): string[] {
  const row = store.db
    .query<{ reported: string }, [string]>('SELECT reported FROM pull_requests WHERE url = ?')
    .get(url);
  return row ? JSON.parse(row.reported) : [];
}

interface PrRow {
  url: string;
  title: string;
  state: PrState;
  checks: PrChecks;
  review: PrReview;
  mergeable: PrMergeable;
  merge_blocker: string | null;
  fixing_since: string | null;
  ci_fixing_since: string | null;
  refreshed_at: string | null;
  refresh_error: string | null;
}

// Marks what nobody said yet they are fixing on the pull request. Returns whether there was any.
function startFixing(store: Store, pr: PullRequest, at: string): boolean {
  const blocker = pr.mergeBlocker !== null && pr.fixingSince === null;
  const ci = isCiRed(pr) && pr.ciFixingSince === null;
  if (blocker) store.db.query('UPDATE pull_requests SET fixing_since = ? WHERE url = ?').run(at, pr.url);
  if (ci) store.db.query('UPDATE pull_requests SET ci_fixing_since = ? WHERE url = ?').run(at, pr.url);
  return blocker || ci;
}

function linksByPr(store: Store, urls: string[]): Map<string, PrLink[]> {
  const rows = store.db
    .query<{ pr_url: string; ticket_id: string; approved_at: string | null }, [string]>(
      `SELECT pr_url, ticket_id, approved_at FROM ticket_prs
       WHERE pr_url IN (SELECT value FROM json_each(?)) ORDER BY created_at, rowid`,
    )
    .all(JSON.stringify(urls));
  const byPr = new Map<string, PrLink[]>();
  for (const row of rows) {
    const link = { ticketId: row.ticket_id, approved: row.approved_at !== null };
    byPr.set(row.pr_url, [...(byPr.get(row.pr_url) ?? []), link]);
  }
  return byPr;
}

// Null for a stored URL that is not a canonical pull request URL: nothing can be read or merged there.
function toPullRequest(row: PrRow, links: PrLink[]): PullRequest | null {
  const ref = parsePrUrl(row.url);
  if (ref?.url !== row.url) return null;
  return {
    url: row.url,
    number: ref.number,
    title: row.title,
    state: row.state,
    checks: row.checks,
    review: row.review,
    mergeable: row.mergeable,
    links,
    mergeBlocker: row.merge_blocker,
    fixingSince: row.fixing_since,
    ciFixingSince: row.ci_fixing_since,
    refreshedAt: row.refreshed_at,
    refreshError: row.refresh_error,
  };
}
