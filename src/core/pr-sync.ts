import { storeAttachments, type BytesAttachment } from './artifacts';
import { STRIPBAY } from './context';
import { nowIso, writeTx, type Store } from './db';
import { failureDetail, recordJournal } from './stripbay-journal';
import { insertEvent } from './events';
import {
  ciNewsKey,
  closedTitle,
  conflictNewsKey,
  isUnmerged,
  mergedTitle,
  mergeVerdict,
  newsBody,
  notClosedTitle,
  notMergedTitle,
  parsePrUrl,
  prNews,
  SHORT_SHA,
  type PrMessage,
  type PrRef,
} from './pr-rules';
import { prThreads } from './pr-threads';
import {
  stripbayMayMerge,
  getPr,
  isReported,
  markClosed,
  markMerged,
  markReported,
  saveRefreshError,
  savePrSnapshot,
  setMergeBlocker,
  stopCiFixing,
  type PrSnapshot,
} from './prs';
import type { JournalKind, PrBrief, PrCheck } from './types';

// A repository on the host: github, github.com, acme/storm.
export type RepoRef = Pick<PrRef, 'forge' | 'host' | 'repo'>;

// No call to the host works until the owner sets its command line up (gh, glab). The message says how.
export class HostNotReady extends Error {}

// Where pull requests live. Every call rejects with a one-line reason.
export interface PrHost {
  // The URL of the open pull request of a branch, null when it has none.
  find(repo: RepoRef, branch: string): Promise<string | null>;
  // Opens the pull request of a pushed branch against the default branch, never as a draft. Resolves to its URL.
  open(repo: RepoRef, branch: string, message: PrMessage): Promise<string>;
  // Gives the pull request another title and description.
  edit(pr: PrRef, message: PrMessage): Promise<void>;
  view(pr: PrRef): Promise<PrSnapshot>;
  // A quick read of what its link shows on hover.
  brief(pr: PrRef): Promise<PrBrief>;
  // Squashed into one commit named after the pull request, remote branch deleted. Refused by the host when
  // the head of `read` is not the last commit anymore.
  merge(pr: PrRef, read: PrSnapshot): Promise<void>;
  // Closed without merging, branch kept: the work can still be picked up again.
  close(pr: PrRef): Promise<void>;
  // The end of the log of a failed check, where it says what went wrong. Null for a check with no log to read.
  failedLog(pr: PrRef, check: PrCheck): Promise<string | null>;
  // Answers in a review thread, by the id it has there.
  reply(pr: PrRef, threadId: string, body: string): Promise<void>;
  // Marks a review thread as resolved, by the id it has there.
  resolve(pr: PrRef, threadId: string): Promise<void>;
}

// The failed checks whose log is attached to a red CI: the first ones tell what broke.
const LOGS_ATTACHED = 3;

// Reads the pull requests again, then merges those Stripbay may merge and that are ready. One it cannot
// merge is journaled on its tickets, once per reason, and retried at every sync. So are a red CI with the end
// of its log, a conflict, a review with its threads and a comment, once each and whole: the agents watching the
// tickets need no watch of their own on GitHub.
export async function syncPrs(store: Store, host: PrHost, urls: string[]): Promise<void> {
  await Promise.all(urls.map((url) => syncPr(store, host, url)));
}

// The owner dropped every ticket of the pull request: it is closed on GitHub, or journaled as not closed
// with GitHub's reason. One merged or closed meanwhile is left as it is.
export async function closePr(store: Store, host: PrHost, url: string): Promise<void> {
  const pr = parsePrUrl(url);
  const known = getPr(store, url);
  if (!pr || !known || !isUnmerged(known)) return;
  const failure = await host.close(pr).then(() => null, hostFailure);
  writeTx(store, () => {
    if (failure === null) markClosed(store, pr.url);
    if (failure === null) journal(store, pr, closedTitle(pr.number));
    else journal(store, pr, notClosedTitle(pr.number, failure), { kind: 'problem' });
  });
}

async function syncPr(store: Store, host: PrHost, url: string): Promise<void> {
  const pr = parsePrUrl(url);
  if (!pr) return;
  let snapshot: PrSnapshot;
  try {
    snapshot = await host.view(pr);
  } catch (error) {
    saveRefreshError(store, url, hostFailure(error));
    const ticketId = getPr(store, url)?.links[0]?.ticketId;
    const title = `PR #${pr.number} not read: ${hostFailure(error)}`;
    recordJournal(store, { source: 'prs', kind: 'problem', title, detail: failureDetail(error), ticketId });
    return;
  }
  const logs = await failedLogs(store, host, pr, snapshot);
  const ready = writeTx(store, () => recordSnapshot(store, pr, snapshot, logs));
  if (!ready) return;
  const failure = await host.merge(pr, snapshot).then(() => null, hostFailure);
  if (failure === null) return recordMerge(store, host, pr);
  writeTx(store, () => {
    if (stripbayMayMerge(store, pr.url)) recordBlocker(store, pr, failure, 'problem'); // unless the approval was withdrawn meanwhile
  });
}

// Stores what GitHub says and what it means for the approved tickets. Returns whether to merge now.
function recordSnapshot(store: Store, pr: PrRef, snapshot: PrSnapshot, logs: BytesAttachment[]): boolean {
  const wasMerged = getPr(store, pr.url)?.state === 'merged';
  savePrSnapshot(store, pr.url, snapshot, nowIso());
  journalNews(store, pr, snapshot, logs);
  // Merged on GitHub without Stripbay, whether it may merge it or not: the agents of its tickets go on from there.
  if (snapshot.state === 'merged' && !wasMerged) journal(store, pr, mergedTitle(pr.number, snapshot.mergeCommit));
  if (!stripbayMayMerge(store, pr.url)) {
    setMergeBlocker(store, pr.url, null);
    return false;
  }
  const verdict = mergeVerdict(snapshot);
  // A blocker stays until GitHub says otherwise: a merge about to be tried again, or a conflict check
  // still running, must not journal the same reason twice.
  const undecided = verdict.action === 'merge' || (verdict.action === 'wait' && snapshot.mergeable === 'unknown');
  if (verdict.action === 'blocked') recordBlocker(store, pr, verdict.why, 'action');
  else if (!undecided) setMergeBlocker(store, pr.url, null);
  return verdict.action === 'merge';
}

// Stripbay merged it: GitHub is read again for the commit the merge made. A merge whose read fails is journaled
// all the same, without it.
async function recordMerge(store: Store, host: PrHost, pr: PrRef): Promise<void> {
  const read = await host.view(pr).catch(() => null);
  writeTx(store, () => {
    markMerged(store, pr.url);
    journal(store, pr, mergedTitle(pr.number, read?.mergeCommit ?? null));
  });
}

// A conflict Stripbay is about to flag as what keeps it from merging is not told twice.
function journalNews(store: Store, pr: PrRef, snapshot: PrSnapshot, logs: BytesAttachment[]): void {
  const ci = ciNewsKey(snapshot.head);
  const flagged = stripbayMayMerge(store, pr.url) ? conflictNewsKey(snapshot.head) : null;
  const news = prNews(pr, snapshot, prThreads(store, pr.url)).filter((item) => item.key !== flagged);
  const fresh = markReported(
    store,
    pr.url,
    news.map((item) => item.key),
  );
  for (const item of news) {
    if (fresh.has(item.key))
      journal(store, pr, item.title, { body: newsBody(item), files: item.key === ci ? logs : [] });
  }
  if (fresh.has(ci)) stopCiFixing(store, pr.url);
}

// A state of the pull request that keeps it from merging (a conflict, a red CI) is its normal life, which the
// agents of its tickets fix: only a merge GitHub refused is a problem.
function recordBlocker(store: Store, pr: PrRef, why: string, kind: JournalKind): void {
  if (setMergeBlocker(store, pr.url, why)) journal(store, pr, notMergedTitle(pr.number, why), { kind });
}

// On every ticket of the pull request: `stripbay claim` reports it to the agents listening on them. In Stripbay's
// journal too, about the first of them: a problem when Stripbay could not do what it tried.
function journal(
  store: Store,
  pr: PrRef,
  title: string,
  { body = pr.url, files = [], kind = 'action' }: News = {},
): void {
  const at = nowIso();
  const links = getPr(store, pr.url)?.links ?? [];
  for (const { ticketId } of links) {
    const eventId = insertEvent(store, ticketId, { kind: 'system', title, body }, STRIPBAY, at);
    storeAttachments(store, ticketId, eventId, files, at);
  }
  recordJournal(store, { source: 'prs', kind, title, detail: body, ticketId: links[0]?.ticketId }, at);
}

interface News {
  body?: string;
  files?: BytesAttachment[];
  kind?: JournalKind;
}

// The end of the logs of the checks that failed on the last commit, when that red CI is news. A log that
// cannot be read is left out: the red CI is journaled all the same.
async function failedLogs(store: Store, host: PrHost, pr: PrRef, snapshot: PrSnapshot): Promise<BytesAttachment[]> {
  if (!snapshot.failedChecks.length || isReported(store, pr.url, ciNewsKey(snapshot.head))) return [];
  const read = snapshot.failedChecks.slice(0, LOGS_ATTACHED).map(async (check): Promise<BytesAttachment[]> => {
    const log = await host.failedLog(pr, check).catch(() => null);
    return log ? [logFile(check, snapshot.head, log)] : [];
  });
  return (await Promise.all(read)).flat();
}

function logFile(check: PrCheck, head: string, log: string): BytesAttachment {
  return {
    type: 'bytes',
    name: `ci-${check.name.replace(/\W+/g, '-')}-${head.slice(0, SHORT_SHA)}.txt`,
    data: new TextEncoder().encode(log),
    caption: `End of the log of ${check.name}`,
  };
}

// Why a call to the host failed, in the one line it rejects with.
export function hostFailure(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.trim().split('\n')[0] ?? '';
}
