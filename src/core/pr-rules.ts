import type { PullRequest } from './types';

// Rules about pull requests that need no database: shared by the server, the CLI and the web UI.

export interface PrRef {
  url: string; // canonical: https://<host>/<owner>/<repo>/pull/<number>
  host: string;
  repo: string; // <owner>/<repo>
  number: number;
}

// What Docket does with a pull request whose tickets are all approved.
// wait: nothing to fix, it is merged once this passes. blocked: someone has to fix it first.
// none: merged or closed, nothing left to merge.
export type MergeVerdict =
  { action: 'merge' } | { action: 'wait'; why: string } | { action: 'blocked'; why: string } | { action: 'none' };

// Accepts what a browser shows (".../pull/12/files?diff=split"), null when it is not a pull request URL.
// One pull request has one URL, however it was typed: https, lowercase, no "www.".
export function parsePrUrl(value: string): PrRef | null {
  const match = /^https?:\/\/(?:www\.)?([^/\s?#]+)\/([^/\s?#]+\/[^/\s?#]+)\/pull\/(\d+)(?:[/?#]\S*)?$/i.exec(
    value.trim(),
  );
  if (!match?.[1] || !match[2] || !match[3]) return null;
  const [host, repo, number] = [match[1].toLowerCase(), match[2].toLowerCase(), Number(match[3])];
  return { url: `https://${host}/${repo}/pull/${number}`, host, repo, number };
}

// Docket never forces a merge: a draft, a conflict, a red CI or a reviewer asking for changes stay
// for someone to fix.
export function mergeVerdict(pr: Pick<PullRequest, 'state' | 'checks' | 'mergeable' | 'review'>): MergeVerdict {
  if (pr.state === 'merged' || pr.state === 'closed') return { action: 'none' };
  if (pr.state === 'unknown') return { action: 'wait', why: 'not read from GitHub yet' };
  if (pr.state === 'draft') return { action: 'blocked', why: 'draft' };
  if (pr.mergeable === 'conflicting') return { action: 'blocked', why: 'conflict' };
  if (pr.checks === 'failing') return { action: 'blocked', why: 'CI failed' };
  if (pr.review === 'changes_requested') return { action: 'blocked', why: 'changes requested' };
  if (pr.checks === 'pending') return { action: 'wait', why: 'CI is running' };
  if (pr.mergeable === 'unknown') return { action: 'wait', why: 'GitHub is checking for conflicts' };
  return { action: 'merge' };
}

// Still to be merged, by Docket or by hand.
export function isUnmerged(pr: Pick<PullRequest, 'state'>): boolean {
  return pr.state !== 'merged' && pr.state !== 'closed';
}

// Docket journals what it did with a pull request as system events with these titles.
export function mergedTitle(number: number): string {
  return `PR #${number} merged`;
}

export function notMergedTitle(number: number, why: string): string {
  return `PR #${number} not merged: ${why}`;
}

export function parseMergeTitle(title: string): 'merged' | 'merge blocked' | null {
  if (/^PR #\d+ merged$/.test(title)) return 'merged';
  return /^PR #\d+ not merged: /.test(title) ? 'merge blocked' : null;
}
