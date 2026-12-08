#!/usr/bin/env bun
import { readFileSync, writeFileSync } from 'node:fs';
import type { PrSnapshot } from '../../src/core/prs';
import type { PrChecks, PrThread } from '../../src/core/types';
import { demoPrsFile, NEW_PR } from './prs';

// The GitHub CLI of the demo: answers what Stripbay asks gh (src/github/gh.ts) from $STRIPBAY_HOME/demo-prs.json, so
// Stripbay opens, reads, answers, merges and closes the demo pull requests without GitHub, and says it is logged in
// to `stripbay doctor`. Serve the demo with STRIPBAY_GH pointing here. Edit the JSON file to play GitHub: a CI turning
// green, a conflict fixed, a new review.

const BRIEF_DELAY_MS = 1200;

const args = Bun.argv.slice(2);
const file = demoPrsFile(process.env.STRIPBAY_HOME ?? '');
const prs: Record<string, PrSnapshot> = JSON.parse(readFileSync(file, 'utf8'));
const [command, action] = args;

if (command === 'api' && action === 'graphql') graphql();
else if (command === 'api') jobLog();
else if (command === 'pr' && action === 'list') list();
else if (command === 'pr' && action === 'create') create();
else if (command === 'pr' && action === 'edit') edit();
else if (command === 'pr' && action === 'merge') merge();
else if (command === 'pr' && action === 'close') close();
else if (command === 'auth' && action === 'status') console.log('github.com\n  ✓ Logged in to github.com account demo');
else fail(`unknown command "${args.slice(0, 2).join(' ')}"`);

function graphql(): void {
  const query = field('query');
  if (query.includes('addPullRequestReviewThreadReply')) reply();
  else if (query.includes('resolveReviewThread')) resolve();
  else if (query.includes('additions')) void brief();
  else view();
}

// gh api graphql --hostname <host> -f owner=<owner> -f name=<name> -F number=<n> -f query=...
function view(): void {
  const host = option('--hostname');
  const number = field('number');
  const pr = prs[`https://${host}/${field('owner')}/${field('name')}/pull/${number}`];
  if (!pr) fail(`Could not resolve to a PullRequest with the number of ${number}.`);
  console.log(JSON.stringify({ data: { repository: { pullRequest: ghView(pr) } } }));
}

// The same, with the brief's query. GitHub takes a moment to answer it: the demo too, so the tooltip shows it waits.
async function brief(): Promise<void> {
  const url = `https://${option('--hostname')}/${field('owner')}/${field('name')}/pull/${field('number')}`;
  const pr = prs[url];
  await Bun.sleep(BRIEF_DELAY_MS);
  if (!pr) fail(`Could not resolve to a PullRequest with the number of ${field('number')}.`);
  console.log(JSON.stringify({ data: { repository: { pullRequest: ghBrief(pr) } } }));
}

// gh api graphql --hostname <host> -f thread=<id> -f body=<text> -f query=mutation...
function reply(): void {
  const comment = { author: 'you', bot: false, body: field('body'), reviewId: null };
  changeThread((thread) => ({ ...thread, comments: [...thread.comments, comment] }));
}

// gh api graphql --hostname <host> -f thread=<id> -f query=mutation...
function resolve(): void {
  changeThread((thread) => ({ ...thread, resolved: true }));
}

function changeThread(change: (thread: PrThread) => PrThread): void {
  const id = field('thread');
  const found = Object.entries(prs).find(([, pr]) => pr.threads.some((thread) => thread.id === id));
  if (!found) fail(`Could not resolve to a node with the global id of '${id}'`);
  const [url, pr] = found;
  save(url, { ...pr, threads: pr.threads.map((thread) => (thread.id === id ? change(thread) : thread)) });
  console.log('{}');
}

// gh api --hostname <host> repos/<owner>/<name>/actions/jobs/<job>/logs
function jobLog(): void {
  console.log(
    [
      '2026-01-01T10:00:00.0000000Z ##[group]Run bun test',
      '2026-01-01T10:00:04.0000000Z error: expect(received).toBe(expected)',
      '2026-01-01T10:00:04.0000000Z Expected: "CHF 12.40"',
      '2026-01-01T10:00:04.0000000Z Received: "CHF 9.90"',
      '2026-01-01T10:00:05.0000000Z ##[error]Process completed with exit code 1.',
      '2026-01-01T10:00:06.0000000Z Post job cleanup.',
    ].join('\n'),
  );
}

// gh pr list --repo <host>/<owner>/<name> --head <branch> --state open --json url --limit 1
function list(): void {
  const prefix = `https://${option('--repo')}/pull/`;
  const open = Object.entries(prs).filter(
    ([url, pr]) => url.startsWith(prefix) && pr.headBranch === option('--head') && isOpen(pr),
  );
  console.log(JSON.stringify(open.map(([url]) => ({ url }))));
}

// gh pr create --repo <host>/<owner>/<name> --head <branch> --title <title> --body <body>
function create(): void {
  const prefix = `https://${option('--repo')}/pull/`;
  const numbers = Object.keys(prs).flatMap((url) => (url.startsWith(prefix) ? [Number(url.slice(prefix.length))] : []));
  const url = `${prefix}${Math.max(0, ...numbers) + 1}`;
  save(url, { ...NEW_PR, title: option('--title'), headBranch: option('--head') });
  console.log(url);
}

// gh pr edit <n> --repo <host>/<owner>/<name> --title <title> --body <body>
function edit(): void {
  const url = `https://${option('--repo')}/pull/${args[2]}`;
  const pr = prs[url];
  if (!pr) fail(`no pull requests found for ${url}`);
  save(url, { ...pr, title: option('--title') });
}

// gh pr merge <n> --repo <host>/<owner>/<name> ...
function merge(): void {
  const repo = option('--repo');
  const url = `https://${repo}/pull/${args[2]}`;
  const pr = prs[url];
  if (pr?.state !== 'open') fail(`Pull request ${repo}#${args[2]} is not open`);
  save(url, { ...pr, state: 'merged', mergeCommit: new Bun.CryptoHasher('sha1').update(url).digest('hex') });
}

// gh pr close <n> --repo <host>/<owner>/<name>
function close(): void {
  const repo = option('--repo');
  const url = `https://${repo}/pull/${args[2]}`;
  const pr = prs[url];
  if (!pr || pr.state === 'merged') fail(`Pull request ${repo}#${args[2]} can't be closed`);
  save(url, { ...pr, state: 'closed' });
}

function save(url: string, pr: PrSnapshot): void {
  writeFileSync(file, JSON.stringify({ ...prs, [url]: pr }, null, 2));
}

function isOpen(pr: PrSnapshot): boolean {
  return pr.state === 'open' || pr.state === 'draft';
}

// The value that follows an option: --repo <value>.
function option(name: string): string {
  return args[args.indexOf(name) + 1] ?? '';
}

function field(name: string): string {
  const prefix = `${name}=`;
  return args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) ?? '';
}

// What GitHub answers to the read of src/github/gh.ts for the snapshot.
function ghView(pr: PrSnapshot): object {
  const feedback = pr.feedback.map((item) => ({ ...item, author: { login: item.author } }));
  return {
    title: pr.title,
    state: pr.state === 'merged' ? 'MERGED' : pr.state === 'closed' ? 'CLOSED' : 'OPEN',
    isDraft: pr.state === 'draft',
    mergeable: pr.mergeable === 'unknown' ? 'UNKNOWN' : pr.mergeable.toUpperCase(),
    reviewDecision: pr.review === 'none' ? null : pr.review.toUpperCase(),
    headRefOid: pr.head,
    headRefName: pr.headBranch,
    mergeCommit: pr.mergeCommit ? { oid: pr.mergeCommit } : null,
    comments: { nodes: feedback.filter((item) => item.verdict === null) },
    reviews: {
      nodes: feedback
        .filter((item) => item.verdict !== null)
        .map((item) => ({ ...item, state: item.verdict?.toUpperCase() })),
    },
    reviewThreads: { nodes: pr.threads.map(ghThread) },
    commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: checkRuns(pr) } } } }] },
  };
}

// What GitHub answers to the brief's read: made-up dates and sizes, the demo snapshot has none.
function ghBrief(pr: PrSnapshot): object {
  const view = ghView(pr);
  const closedAt = pr.state === 'merged' || pr.state === 'closed' ? hoursAgo(3) : null;
  return {
    ...view,
    createdAt: hoursAgo(50),
    mergedAt: pr.state === 'merged' ? closedAt : null,
    closedAt,
    additions: pr.title.length * 7,
    deletions: pr.title.length * 2,
    author: { login: 'octocat' },
    commits: { nodes: [{ commit: { statusCheckRollup: ROLLUPS[pr.checks] } }] },
  };
}

const ROLLUPS: Record<PrChecks, { state: string } | null> = {
  none: null,
  passing: { state: 'SUCCESS' },
  pending: { state: 'PENDING' },
  failing: { state: 'FAILURE' },
};

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

function ghThread(thread: PrThread): object {
  const comments = thread.comments.map((comment) => ({
    body: comment.body,
    author: { login: comment.author, __typename: comment.bot ? 'Bot' : 'User' },
    pullRequestReview: comment.reviewId ? { id: comment.reviewId } : null,
  }));
  return { ...thread, isResolved: thread.resolved, comments: { nodes: comments } };
}

function checkRuns(pr: PrSnapshot): object[] {
  if (pr.checks === 'none') return [];
  if (pr.checks === 'passing') return [run('ci', 'COMPLETED', 'SUCCESS')];
  if (pr.checks === 'pending') return [run('ci', 'IN_PROGRESS', null)];
  const failed = pr.failedChecks.length ? pr.failedChecks : [{ name: 'ci', url: null }];
  return failed.map((check) => ({ ...run(check.name, 'COMPLETED', 'FAILURE'), detailsUrl: check.url }));
}

function run(name: string, status: string, conclusion: string | null): object {
  return { name, status, conclusion };
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
