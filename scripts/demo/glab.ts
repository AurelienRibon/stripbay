#!/usr/bin/env bun
import { readFileSync, writeFileSync } from 'node:fs';
import type { PrSnapshot } from '../../src/core/prs';
import type { PrChecks, PrFeedback, PrThread } from '../../src/core/types';
import { demoPrsFile, NEW_PR } from './prs';

// The GitLab CLI of the demo: answers what Stripbay asks glab (src/gitlab) from $STRIPBAY_HOME/demo-prs.json, as
// gh.ts does for GitHub, so Stripbay opens, reads, answers, merges and closes the demo merge requests without
// GitLab. It is logged in to every host named gitlab.*. Serve the demo with STRIPBAY_GLAB pointing here.

const args = Bun.argv.slice(2);
const file = demoPrsFile(process.env.STRIPBAY_HOME ?? '');
const prs: Record<string, PrSnapshot> = JSON.parse(readFileSync(file, 'utf8'));
const host = option('--hostname');

function main(): void {
  if (args[0] === 'config') {
    console.log(option('--host').startsWith('gitlab.') ? 'demo-token' : '');
  } else if (args[0] === 'auth') {
    console.log('gitlab.com\n  ✓ Logged in to gitlab.com as demo (keyring)');
  } else if (args[0] === 'api' && args.includes('graphql')) {
    read();
  } else if (args[0] === 'api') {
    rest();
  } else {
    fail(`unknown command "${args.slice(0, 2).join(' ')}"`);
  }
}

// ------------------------------------------------------------------------------
// MARK: WHAT STRIPBAY ASKS
// ------------------------------------------------------------------------------

// glab api --hostname <host> graphql --raw-field path=<project> --raw-field iid=<n> --raw-field query=...
function read(): void {
  const pr = prs[urlOf(field('path'), field('iid'))];
  const mergeRequest = pr ? { ...view(pr), ...BRIEF } : null;
  console.log(JSON.stringify({ data: { project: { mergeRequest } } }));
}

// glab api --hostname <host> projects/<project>/... --method <method> --raw-field <name>=<value>...
function rest(): void {
  const path = args.find((arg) => arg.startsWith('projects/')) ?? '';
  const [, project = '', rest = ''] = /^projects\/([^/?]+)(.*)$/.exec(path) ?? [];
  const repo = decodeURIComponent(project);
  const [, number, action = ''] = /^\/merge_requests\/(\d+)(.*)$/.exec(rest) ?? [];
  if (number) change(urlOf(repo, number), action);
  else if (rest.startsWith('/merge_requests?')) list(repo, new URLSearchParams(rest.split('?')[1]));
  else if (rest === '/merge_requests') create(repo);
  else if (rest.startsWith('/jobs/')) console.log(JOB_LOG);
  else answer({ default_branch: 'main' });
}

function list(repo: string, query: URLSearchParams): void {
  const open = Object.entries(prs).filter(
    ([url, pr]) => url.startsWith(urlOf(repo, '')) && pr.headBranch === query.get('source_branch') && isOpen(pr),
  );
  answer(open.map(([url]) => ({ web_url: url })));
}

function create(repo: string): void {
  const prefix = urlOf(repo, '');
  const numbers = Object.keys(prs).flatMap((url) => (url.startsWith(prefix) ? [Number(url.slice(prefix.length))] : []));
  const url = urlOf(repo, String(Math.max(0, ...numbers) + 1));
  save(url, { ...NEW_PR, title: field('title'), headBranch: field('source_branch') });
  answer({ web_url: url });
}

// What a call does to a merge request: "/merge", "/discussions/<id>/notes", "/discussions/<id>", or its own fields.
function change(url: string, action: string): void {
  const pr = prs[url];
  if (!pr) fail('glab: 404 Not found (HTTP 404)');
  const [, thread, notes] = /^\/discussions\/([^/]+)(\/notes)?$/.exec(action) ?? [];
  if (option('--method') === 'GET') {
    answer({ detailed_merge_status: view(pr).detailedMergeStatus.toLowerCase() });
  } else if (action === '/merge') {
    if (pr.state !== 'open' || pr.mergeable === 'conflicting') fail('glab: 405 Method Not Allowed (HTTP 405)');
    save(url, { ...pr, state: 'merged', mergeCommit: new Bun.CryptoHasher('sha1').update(url).digest('hex') });
  } else if (thread) {
    const comment = { author: 'you', bot: false, body: field('body'), reviewId: null };
    const answered = (each: PrThread) =>
      notes ? { ...each, comments: [...each.comments, comment] } : { ...each, resolved: true };
    save(url, { ...pr, threads: pr.threads.map((each) => (each.id === thread ? answered(each) : each)) });
  } else if (field('state_event') === 'close') {
    save(url, { ...pr, state: 'closed' });
  } else {
    save(url, { ...pr, title: field('title') });
  }
}

const JOB_LOG = [
  '2026-01-01T10:00:00.000000Z 00O \x1b[32;1m$ bun test\x1b[0;m',
  '2026-01-01T10:00:04.000000Z 01O error: expect(received).toBe(expected)',
  '2026-01-01T10:00:04.000000Z 01O Expected: "CHF 12.40"',
  '2026-01-01T10:00:04.000000Z 01O Received: "CHF 9.90"',
  '2026-01-01T10:00:05.000000Z 00O \x1b[31;1mERROR: Job failed: exit code 1\x1b[0;m',
].join('\n');

// ------------------------------------------------------------------------------
// MARK: WHAT GITLAB ANSWERS
// ------------------------------------------------------------------------------

const PIPELINES: Record<PrChecks, string | null> = {
  none: null,
  passing: 'SUCCESS',
  pending: 'RUNNING',
  failing: 'FAILED',
};

// Made up, the demo snapshot has none.
const BRIEF = {
  createdAt: hoursAgo(50),
  mergedAt: null,
  closedAt: null,
  author: { username: 'tanuki' },
  diffStatsSummary: { additions: 180, deletions: 40 },
};

function view(pr: PrSnapshot) {
  const status = PIPELINES[pr.checks];
  const jobs = pr.failedChecks.map(({ name, url }) => ({
    name,
    allowFailure: false,
    webPath: url && new URL(url).pathname,
  }));
  return {
    title: pr.title,
    state: isOpen(pr) ? 'opened' : pr.state,
    draft: pr.state === 'draft',
    conflicts: pr.mergeable === 'conflicting',
    detailedMergeStatus: mergeStatus(pr),
    diffHeadSha: pr.head,
    sourceBranch: pr.headBranch,
    mergeCommitSha: pr.mergeCommit,
    approvedBy: { nodes: pr.review === 'approved' ? [{ username: 'tanuki' }] : [] },
    reviewers: { nodes: [] },
    headPipeline: status && { status, path: null, jobs: { nodes: jobs } },
    discussions: { nodes: [...pr.feedback.map(comment), ...pr.threads.map(discussion)] },
  };
}

function mergeStatus(pr: PrSnapshot): string {
  if (pr.state === 'draft') return 'DRAFT_STATUS';
  if (pr.mergeable !== 'mergeable') return pr.mergeable === 'conflicting' ? 'CONFLICT' : 'CHECKING';
  if (pr.review === 'changes_requested') return 'REQUESTED_CHANGES';
  return pr.review === 'review_required' ? 'NOT_APPROVED' : 'MERGEABLE';
}

const VERDICTS: Record<string, string> = {
  approved: 'approved this merge request',
  changes_requested: 'requested changes',
};

function comment({ id, url, author, verdict, body }: PrFeedback) {
  const said = verdict && VERDICTS[verdict];
  const note = { id, url, system: Boolean(said), body: said || body, author: { username: author, bot: false } };
  return { id: `comment-${id}`, resolvable: false, resolved: false, notes: { nodes: [note] } };
}

function discussion(thread: PrThread) {
  const position = { filePath: thread.path, newLine: thread.line, oldLine: null };
  const notes = thread.comments.map(({ author, bot, body, reviewId }, index) => ({
    id: reviewId ?? `${thread.id}-${index}`,
    system: false,
    body,
    author: { username: author, bot },
    position,
  }));
  return { id: thread.id, resolvable: true, resolved: thread.resolved, notes: { nodes: notes } };
}

// ------------------------------------------------------------------------------
// MARK: HELPERS
// ------------------------------------------------------------------------------

function urlOf(repo: string, number: string): string {
  return `https://${host}/${repo}/-/merge_requests/${number}`;
}

function isOpen(pr: PrSnapshot): boolean {
  return pr.state === 'open' || pr.state === 'draft';
}

function save(url: string, pr: PrSnapshot): void {
  writeFileSync(file, JSON.stringify({ ...prs, [url]: pr }, null, 2));
}

function answer(value: object): void {
  console.log(JSON.stringify(value));
}

// The value that follows an option: --hostname <value>.
function option(name: string): string {
  return args[args.indexOf(name) + 1] ?? '';
}

function field(name: string): string {
  const prefix = `${name}=`;
  return args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) ?? '';
}

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

main(); // last: it reads the constants above
