import type { PrCheck, PrEventKind, PrFeedback, PrVerdict, PullRequest } from './types';

// Rules about pull requests that need no database: shared by the server, the CLI and the web UI.

export interface PrRef {
  url: string; // canonical: https://<host>/<owner>/<repo>/pull/<number>
  host: string;
  repo: string; // <owner>/<repo>
  number: number;
}

// Something GitHub says of a pull request that the agents working on it have to know. It is journaled on
// the tickets once: `key` names it for good.
export interface PrNews {
  key: string;
  title: string;
  url: string;
}

// What Docket does with a pull request whose tickets are all approved.
// wait: nothing to fix, it is merged once this passes. blocked: someone has to fix it first.
// none: merged or closed, nothing left to merge.
export type MergeVerdict =
  { action: 'merge' } | { action: 'wait'; why: string } | { action: 'blocked'; why: string } | { action: 'none' };

// Why a red CI keeps Docket from merging a pull request.
export const CI_FAILED = 'CI failed';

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
  if (pr.checks === 'failing') return { action: 'blocked', why: CI_FAILED };
  if (pr.review === 'changes_requested') return { action: 'blocked', why: 'changes requested' };
  if (pr.checks === 'pending') return { action: 'wait', why: 'CI is running' };
  if (pr.mergeable === 'unknown') return { action: 'wait', why: 'GitHub is checking for conflicts' };
  return { action: 'merge' };
}

// Still to be merged, by Docket or by hand.
export function isUnmerged(pr: Pick<PullRequest, 'state'>): boolean {
  return pr.state !== 'merged' && pr.state !== 'closed';
}

// Still to be merged, with a red CI on its last commit.
export function isCiRed(pr: Pick<PullRequest, 'state' | 'checks'>): boolean {
  return isUnmerged(pr) && pr.checks === 'failing';
}

// What an agent fixing the pull request is on: what keeps Docket from merging it, else its red CI.
export function whatToFix(pr: Pick<PullRequest, 'mergeBlocker'>): string {
  return pr.mergeBlocker ?? CI_FAILED;
}

// Names the red CI of a commit among the news of its pull request.
export function ciNewsKey(head: string): string {
  return `ci:${head}`;
}

// A red CI, once per head commit, then each review and comment worth reading.
export function prNews(pr: PrRef, read: { head: string; failedChecks: PrCheck[]; feedback: PrFeedback[] }): PrNews[] {
  const [failed] = read.failedChecks;
  const ci: PrNews[] = failed
    ? [
        {
          key: ciNewsKey(read.head),
          title: ciFailedTitle(pr.number, read.head, read.failedChecks),
          url: failed.url ?? `${pr.url}/checks`,
        },
      ]
    : [];
  const feedback = read.feedback.flatMap((item) => {
    const title = feedbackTitle(pr.number, item);
    return title ? [{ key: item.id, title, url: item.url }] : [];
  });
  return [...ci, ...feedback];
}

// Docket journals what it did with a pull request, and what it read about it, as system events with these
// titles.
export function mergedTitle(number: number): string {
  return `PR #${number} merged`;
}

export function notMergedTitle(number: number, why: string): string {
  return `PR #${number} not merged: ${why}`;
}

export function closedTitle(number: number): string {
  return `PR #${number} closed`;
}

export function notClosedTitle(number: number, why: string): string {
  return `PR #${number} not closed: ${why}`;
}

export function parsePrTitle(title: string): PrEventKind | null {
  if (/^PR #\d+ merged$/.test(title)) return 'merged';
  if (/^PR #\d+ not merged: /.test(title)) return 'merge blocked';
  if (/^PR #\d+: CI failed /.test(title)) return 'ci failed';
  return /^PR #\d+: (review|comment) from /.test(title) ? 'feedback' : null;
}

const SHORT_SHA = 7;
const EXCERPT_LENGTH = 140;
const VERDICTS: Record<PrVerdict, string> = {
  approved: 'approved',
  changes_requested: 'changes requested',
  commented: 'commented',
};

function ciFailedTitle(number: number, head: string, failed: PrCheck[]): string {
  return `PR #${number}: CI failed on ${head.slice(0, SHORT_SHA)}: ${failed.map((check) => check.name).join(', ')}`;
}

// "PR #12: review from ada (changes requested, 2 comments): <first words>", or "PR #12: comment from ada:
// <first words>". Null when there is nothing to tell: only words of the agents, or a review saying nothing.
function feedbackTitle(number: number, feedback: PrFeedback): string | null {
  const [words] = [feedback.body, ...feedback.inline].filter((text) => text.trim() && !isAgentReply(text));
  const decides = feedback.verdict === 'approved' || feedback.verdict === 'changes_requested';
  if (words === undefined && !decides) return null;
  const from = `PR #${number}: ${feedback.verdict ? 'review' : 'comment'} from ${feedback.author}`;
  const details = feedback.verdict
    ? ` (${[VERDICTS[feedback.verdict], inlineCount(feedback)].filter(Boolean).join(', ')})`
    : '';
  return words === undefined ? `${from}${details}` : `${from}${details}: ${excerpt(words)}`;
}

// Agents open what they write on a pull request with these words: no news to them.
function isAgentReply(text: string): boolean {
  return text.trimStart().startsWith('Claude here');
}

function inlineCount({ inline }: PrFeedback): string {
  if (!inline.length) return '';
  return inline.length === 1 ? '1 comment' : `${inline.length} comments`;
}

function excerpt(text: string): string {
  const line = text.trim().replace(/\s+/g, ' ');
  return line.length > EXCERPT_LENGTH ? `${line.slice(0, EXCERPT_LENGTH - 1)}…` : line;
}
