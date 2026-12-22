import type {
  PrCheck,
  PrEventKind,
  PrFeedback,
  PrMergeable,
  PrState,
  PrThread,
  PrVerdict,
  PullRequest,
  ReviewThread,
} from './types';

// Rules about pull requests that need no database: shared by the server, the CLI and the web UI.

export interface PrRef {
  url: string; // canonical: https://<host>/<owner>/<repo>/pull/<number>, or .../-/merge_requests/<number> on GitLab
  forge: Forge;
  host: string;
  repo: string; // <owner>/<repo>, <group>/<subgroup>/<project> on GitLab
  number: number;
}

// What hosts a repository. The merge requests of GitLab are pull requests everywhere in Stripbay.
export type Forge = 'github' | 'gitlab';

// How a pull request reads on GitHub: its title names the commit Stripbay squashes it into.
export interface PrMessage {
  title: string;
  body: string; // markdown, may be empty
}

// Something GitHub says of a pull request that the agents working on it have to know. It is journaled on
// the tickets once: `key` names it for good.
export interface PrNews {
  key: string;
  title: string;
  url: string;
  text: string; // what was written, whole: the review and its threads, the comment. Empty when nothing was
}

// What the news of a pull request are read from.
export interface PrRead {
  state: PrState;
  mergeable: PrMergeable;
  head: string;
  failedChecks: PrCheck[];
  feedback: PrFeedback[];
}

// What Stripbay does with a pull request whose tickets are all approved.
// wait: nothing to fix, it is merged once this passes. blocked: someone has to fix it first.
// none: merged or closed, nothing left to merge.
export type MergeVerdict =
  { action: 'merge' } | { action: 'wait'; why: string } | { action: 'blocked'; why: string } | { action: 'none' };

// Why a red CI, or a conflict, keeps Stripbay from merging a pull request.
export const CI_FAILED = 'CI failed';
export const CONFLICT = 'conflict';

// Accepts what a browser shows (".../pull/12/files?diff=split"), null when it is not a pull request URL.
// One pull request has one URL, however it was typed: https, lowercase, no "www.". A GitLab may have http alone: its
// address stays as given.
export function parsePrUrl(value: string): PrRef | null {
  const github = PULL_URL.exec(value.trim());
  const match = github ?? MERGE_REQUEST_URL.exec(value.trim());
  if (!match?.[1] || !match[2] || !match[3]) return null;
  const host = match[1].toLowerCase();
  const repo = match[2].toLowerCase();
  const number = Number(match[3]);
  if (github) {
    return { url: `https://${host}/${repo}/pull/${number}`, forge: 'github', host, repo, number };
  }
  const scheme = /^http:/i.test(value.trim()) ? 'http' : 'https';
  return { url: `${scheme}://${host}/${repo}/-/merge_requests/${number}`, forge: 'gitlab', host, repo, number };
}

// Where the pull requests of a repository are: followed by a number, the page of that one.
export function pullsUrl({ url }: PrRef): string {
  return url.slice(0, url.lastIndexOf('/'));
}

// "GitHub" or "GitLab": where the pull request of this URL lives, as the owner reads it.
export function forgeName(prUrl: string): string {
  return FORGE_NAMES[parsePrUrl(prUrl)?.forge ?? 'github'];
}

// A pull request written like a commit message: the title on the first line, then its description. Null when
// it has no title.
export function parsePrMessage(text: string): PrMessage | null {
  const [title = '', ...rest] = text.trim().split('\n');
  return title.trim() ? { title: title.trim(), body: rest.join('\n').trim() } : null;
}

// Stripbay never forces a merge: a draft, a conflict, a red CI or a reviewer asking for changes stay
// for someone to fix.
export function mergeVerdict(pr: Pick<PullRequest, 'state' | 'checks' | 'mergeable' | 'review'>): MergeVerdict {
  if (pr.state === 'merged' || pr.state === 'closed') return { action: 'none' };
  if (pr.state === 'unknown') return { action: 'wait', why: 'not read yet' };
  if (pr.state === 'draft') return { action: 'blocked', why: 'draft' };
  if (pr.mergeable === 'conflicting') return { action: 'blocked', why: CONFLICT };
  if (pr.checks === 'failing') return { action: 'blocked', why: CI_FAILED };
  if (pr.review === 'changes_requested') return { action: 'blocked', why: 'changes requested' };
  if (pr.checks === 'pending') return { action: 'wait', why: 'CI is running' };
  if (pr.mergeable === 'unknown') return { action: 'wait', why: 'checking for conflicts' };
  return { action: 'merge' };
}

// Still to be merged, by Stripbay or by hand.
export function isUnmerged(pr: { state: PrState }): boolean {
  return pr.state !== 'merged' && pr.state !== 'closed';
}

// About to change: GitHub has not said whether it conflicts, a conflict is to be resolved, or Stripbay waits to
// merge it (`mayMerge`).
export function isUnsettled(pr: Pick<PullRequest, 'state' | 'mergeable'>, mayMerge: boolean): boolean {
  return isUnmerged(pr) && (mayMerge || pr.mergeable !== 'mergeable');
}

// The conflict that kept Stripbay from merging it may be gone: GitHub is checking again, after a push.
export function isRecheckingConflict(pr: Pick<PullRequest, 'mergeBlocker' | 'mergeable'>): boolean {
  return pr.mergeBlocker === CONFLICT && pr.mergeable === 'unknown';
}

// Still to be merged, with a red CI on its last commit.
export function isCiRed(pr: Pick<PullRequest, 'state' | 'checks'>): boolean {
  return isUnmerged(pr) && pr.checks === 'failing';
}

// What an agent fixing the pull request is on: what keeps Stripbay from merging it, else its red CI.
export function whatToFix(pr: Pick<PullRequest, 'mergeBlocker'>): string {
  return pr.mergeBlocker ?? CI_FAILED;
}

// Names the red CI of a commit among the news of its pull request.
export function ciNewsKey(head: string): string {
  return `ci:${head}`;
}

// Names the conflict of a commit with the base branch among the news of its pull request.
export function conflictNewsKey(head: string): string {
  return `conflict:${head}`;
}

// A red CI and a conflict, once per head commit, then each review and comment worth reading.
export function prNews(pr: PrRef, read: PrRead, threads: ReviewThread[]): PrNews[] {
  const [failed] = read.failedChecks;
  const ci: PrNews[] = failed
    ? [
        {
          key: ciNewsKey(read.head),
          title: ciFailedTitle(pr.number, read.head, read.failedChecks),
          url: failed.url ?? `${pr.url}/checks`,
          text: '',
        },
      ]
    : [];
  const conflict: PrNews[] =
    isUnmerged(read) && read.mergeable === 'conflicting'
      ? [{ key: conflictNewsKey(read.head), title: conflictTitle(pr.number), url: pr.url, text: '' }]
      : [];
  const feedback = read.feedback.flatMap((item) => feedbackNews(pr.number, item, threads) ?? []);
  return [...ci, ...conflict, ...feedback];
}

// What Stripbay journals of a pull request: the link its title opens, then what was written, whole.
export function newsBody(news: Pick<PrNews, 'url' | 'text'>): string {
  return news.text ? `${news.url}\n\n${news.text}` : news.url;
}

// The body of a system event as a link and words: Stripbay journals a pull request with its link first.
export function splitNewsBody(body: string): { url: string | null; text: string } {
  const [first = '', ...rest] = body.trim().split('\n');
  if (!/^https?:\/\/\S+$/.test(first)) return { url: null, text: body.trim() };
  return { url: first, text: rest.join('\n').trim() };
}

// What agents call a review thread by, and resolve it with.
export function threadRef(id: number): string {
  return `t${id}`;
}

// Null when it is not the name of a thread.
export function parseThreadRef(ref: string): number | null {
  const match = /^t(\d+)$/i.exec(ref.trim());
  return match ? Number(match[1]) : null;
}

// A thread as text: "[t41] src/chart.ts:12", then who wrote what, oldest first.
export function threadLines(thread: ReviewThread): string[] {
  const where = thread.line === null ? thread.path : `${thread.path}:${thread.line}`;
  const comments = thread.comments.flatMap((comment) => {
    const [first = '', ...rest] = comment.body.trim().split('\n');
    return [`  ${comment.author}: ${first}`, ...rest.map((line) => `  ${line}`)];
  });
  return [`[${thread.ref}] ${where}`.trimEnd(), ...comments];
}

// What an agent answers on a pull request, opened so the reader knows an agent wrote it.
export function signReply(reply: string): string {
  return isAgentReply(reply) ? reply.trim() : `${AGENT_OPENING} 👋 ${reply.trim()}`;
}

// Whether a reply to the thread reaches someone: the one who opened it is a person, not an app.
export function wantsReply(thread: PrThread): boolean {
  return thread.comments[0]?.bot === false;
}

// Stripbay journals what it did with a pull request, and what it read about it, as system events with these
// titles.
// "PR #12 merged as 4f2a9c1": the commit the merge made, for what comes after it (a deploy, a pull).
export function mergedTitle(number: number, commit: string | null): string {
  return commit ? `PR #${number} merged as ${commit.slice(0, SHORT_SHA)}` : `PR #${number} merged`;
}

export function notMergedTitle(number: number, why: string): string {
  return `PR #${number} not merged: ${why}`;
}

// "Branch storm-12-chart merged into main as 4f2a9c1": the merge Stripbay makes on this machine where there is no
// GitHub (local-merges.ts), told to the agents as that of a pull request.
export function localMergedTitle(branch: string, base: string, commit: string | null): string {
  return `Branch ${branch} merged into ${base}${commit ? ` as ${commit.slice(0, SHORT_SHA)}` : ''}`;
}

export function localNotMergedTitle(branch: string, base: string, why: string): string {
  return `Branch ${branch} not merged into ${base}: ${why}`;
}

export function closedTitle(number: number): string {
  return `PR #${number} closed`;
}

export function notClosedTitle(number: number, why: string): string {
  return `PR #${number} not closed: ${why}`;
}

export function parsePrTitle(title: string): PrEventKind | null {
  if (/^PR #\d+ merged( as [0-9a-f]+)?$/.test(title)) return 'merged';
  if (/^Branch \S+ merged into \S+( as [0-9a-f]+)?$/.test(title)) return 'merged';
  if (/^PR #\d+ not merged: /.test(title)) return 'merge blocked';
  if (/^Branch \S+ not merged into \S+: /.test(title)) return 'merge blocked';
  if (/^PR #\d+: CI failed /.test(title)) return 'ci failed';
  if (/^PR #\d+: conflict /.test(title)) return 'conflict';
  return /^PR #\d+: (review|comment) from /.test(title) ? 'feedback' : null;
}

// The number of the pull request an event of Stripbay is about ("PR #12 merged"), null for any other title.
export function parsePrNumber(title: string): number | null {
  const match = /^PR #(\d+)\b/.exec(title);
  return match ? Number(match[1]) : null;
}

export const SHORT_SHA = 7; // how much of a commit sha is shown
export const FORGE_NAMES: Record<Forge, string> = { github: 'GitHub', gitlab: 'GitLab' };
const PULL_URL = /^https?:\/\/(?:www\.)?([^/\s?#]+)\/([^/\s?#]+\/[^/\s?#]+)\/pull\/(\d+)(?:[/?#]\S*)?$/i;
// Its projects sit in groups, as deep as they like.
const MERGE_REQUEST_URL =
  /^https?:\/\/(?:www\.)?([^/\s?#]+)\/([^/\s?#]+(?:\/[^/\s?#]+)+)\/-\/merge_requests\/(\d+)(?:[/?#]\S*)?$/i;
const EXCERPT_LENGTH = 140;
const AGENT_OPENING = 'Claude here';
const VERDICTS: Record<PrVerdict, string> = {
  approved: 'approved',
  changes_requested: 'changes requested',
  commented: 'commented',
};

function ciFailedTitle(number: number, head: string, failed: PrCheck[]): string {
  return `PR #${number}: CI failed on ${head.slice(0, SHORT_SHA)}: ${failed.map((check) => check.name).join(', ')}`;
}

function conflictTitle(number: number): string {
  return `PR #${number}: conflict with its base branch`;
}

// "PR #12: review from ada (changes requested, 2 comments): <first words>", or "PR #12: comment from ada:
// <first words>", with the whole review and the threads it wrote in as text. Null when there is nothing to tell:
// only words of the agents, or a review saying nothing.
function feedbackNews(number: number, feedback: PrFeedback, threads: ReviewThread[]): PrNews | null {
  const written = threads.filter((thread) => thread.comments.some((comment) => comment.reviewId === feedback.id));
  const inline = written.flatMap((thread) => thread.comments.filter((comment) => comment.reviewId === feedback.id));
  const [words] = [feedback.body, ...inline.map((comment) => comment.body)].filter(
    (text) => text.trim() && !isAgentReply(text),
  );
  const decides = feedback.verdict === 'approved' || feedback.verdict === 'changes_requested';
  if (words === undefined && !decides) return null;
  const from = `PR #${number}: ${feedback.verdict ? 'review' : 'comment'} from ${feedback.author}`;
  const details = feedback.verdict
    ? ` (${[VERDICTS[feedback.verdict], commentCount(inline.length)].filter(Boolean).join(', ')})`
    : '';
  const title = words === undefined ? `${from}${details}` : `${from}${details}: ${excerpt(words)}`;
  const text = [feedback.body.trim(), ...written.map((thread) => threadLines(thread).join('\n'))].filter(Boolean);
  return { key: feedback.id, title, url: feedback.url, text: text.join('\n\n') };
}

// Agents open what they write on a pull request with these words: no news to them.
function isAgentReply(text: string): boolean {
  return text.trimStart().startsWith(AGENT_OPENING);
}

function commentCount(count: number): string {
  if (!count) return '';
  return count === 1 ? '1 comment' : `${count} comments`;
}

// The first words on one line, without the comments tools hide in their markdown.
function excerpt(text: string): string {
  const line = text
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  return line.length > EXCERPT_LENGTH ? `${line.slice(0, EXCERPT_LENGTH - 1)}…` : line;
}
