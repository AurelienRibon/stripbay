import { DOCKET } from './context';
import { nowIso, writeTx, type Store } from './db';
import { insertEvent } from './events';
import {
  ciNewsKey,
  closedTitle,
  isUnmerged,
  mergedTitle,
  mergeVerdict,
  notClosedTitle,
  notMergedTitle,
  parsePrUrl,
  prNews,
  type PrRef,
} from './pr-rules';
import {
  docketMayMerge,
  getPr,
  markClosed,
  markMerged,
  markReported,
  saveRefreshError,
  savePrSnapshot,
  setMergeBlocker,
  stopCiFixing,
  type PrSnapshot,
} from './prs';

// Where pull requests live. Every call rejects with a one-line reason.
export interface PrHost {
  view(pr: PrRef): Promise<PrSnapshot>;
  // Squashed into one commit named after the pull request, remote branch deleted. Refused by the host when
  // the head of `read` is not the last commit anymore.
  merge(pr: PrRef, read: PrSnapshot): Promise<void>;
  // Closed without merging, branch kept: the work can still be picked up again.
  close(pr: PrRef): Promise<void>;
}

// Reads the pull requests again, then merges those Docket may merge and that are ready. One it cannot
// merge is journaled on its tickets, once per reason, and retried at every sync. So are a red CI, a review
// and a comment, once each: the agents watching the tickets need no watch of their own on GitHub.
export async function syncPrs(store: Store, host: PrHost, urls: string[]): Promise<void> {
  await Promise.all(urls.map((url) => syncPr(store, host, url)));
}

// The owner dropped every ticket of the pull request: it is closed on GitHub, or journaled as not closed
// with GitHub's reason. One merged or closed meanwhile is left as it is.
export async function closePr(store: Store, host: PrHost, url: string): Promise<void> {
  const pr = parsePrUrl(url);
  const known = getPr(store, url);
  if (!pr || !known || !isUnmerged(known)) return;
  const failure = await host.close(pr).then(() => null, reason);
  writeTx(store, () => {
    if (failure === null) markClosed(store, pr.url);
    journal(store, pr, failure === null ? closedTitle(pr.number) : notClosedTitle(pr.number, failure));
  });
}

async function syncPr(store: Store, host: PrHost, url: string): Promise<void> {
  const pr = parsePrUrl(url);
  if (!pr) return;
  let snapshot: PrSnapshot;
  try {
    snapshot = await host.view(pr);
  } catch (error) {
    return saveRefreshError(store, url, reason(error));
  }
  const ready = writeTx(store, () => recordSnapshot(store, pr, snapshot));
  if (!ready) return;
  const failure = await host.merge(pr, snapshot).then(() => null, reason);
  writeTx(store, () => {
    if (failure === null) {
      markMerged(store, pr.url);
      journal(store, pr, mergedTitle(pr.number));
    } else if (docketMayMerge(store, pr.url)) {
      recordBlocker(store, pr, failure); // unless the approval was withdrawn meanwhile
    }
  });
}

// Stores what GitHub says and what it means for the approved tickets. Returns whether to merge now.
function recordSnapshot(store: Store, pr: PrRef, snapshot: PrSnapshot): boolean {
  const wasMerged = getPr(store, pr.url)?.state === 'merged';
  savePrSnapshot(store, pr.url, snapshot, nowIso());
  journalNews(store, pr, snapshot);
  if (!docketMayMerge(store, pr.url)) {
    setMergeBlocker(store, pr.url, null);
    return false;
  }
  const verdict = mergeVerdict(snapshot);
  // A blocker stays until GitHub says otherwise: a merge about to be tried again, or a conflict check
  // still running, must not journal the same reason twice.
  const undecided = verdict.action === 'merge' || (verdict.action === 'wait' && snapshot.mergeable === 'unknown');
  if (verdict.action === 'blocked') recordBlocker(store, pr, verdict.why);
  else if (!undecided) setMergeBlocker(store, pr.url, null);
  if (snapshot.state === 'merged' && !wasMerged) journal(store, pr, mergedTitle(pr.number));
  return verdict.action === 'merge';
}

function journalNews(store: Store, pr: PrRef, snapshot: PrSnapshot): void {
  const news = prNews(pr, snapshot);
  const fresh = markReported(
    store,
    pr.url,
    news.map((item) => item.key),
  );
  for (const item of news) if (fresh.has(item.key)) journal(store, pr, item.title, item.url);
  if (fresh.has(ciNewsKey(snapshot.head))) stopCiFixing(store, pr.url);
}

function recordBlocker(store: Store, pr: PrRef, why: string): void {
  if (setMergeBlocker(store, pr.url, why)) journal(store, pr, notMergedTitle(pr.number, why));
}

// On every ticket of the pull request: `docket claim` reports it to the agents listening on them.
function journal(store: Store, pr: PrRef, title: string, link = pr.url): void {
  const at = nowIso();
  for (const { ticketId } of getPr(store, pr.url)?.links ?? []) {
    insertEvent(store, ticketId, { kind: 'system', title, body: link }, DOCKET, at);
  }
}

function reason(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.trim().split('\n')[0] ?? '';
}
