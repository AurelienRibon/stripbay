#!/usr/bin/env bun
import { readFileSync, writeFileSync } from 'node:fs';
import type { PrSnapshot } from '../../src/core/prs';
import type { PrThread } from '../../src/core/types';
import { demoPrsFile } from './prs';

// The GitHub CLI of the demo: answers the GraphQL read, `gh pr merge` and `gh pr close` from
// $DOCKET_HOME/demo-prs.json, so Docket reads, merges and closes the demo pull requests without GitHub. Serve the demo with DOCKET_GH
// pointing here. Edit the JSON file to play GitHub: a CI turning green, a conflict fixed, a new review.

const args = Bun.argv.slice(2);
const file = demoPrsFile(process.env.DOCKET_HOME ?? '');
const prs: Record<string, PrSnapshot> = JSON.parse(readFileSync(file, 'utf8'));

if (args[0] === 'api' && args[1] === 'graphql') view();
else if (args[0] === 'pr' && args[1] === 'merge') merge();
else if (args[0] === 'pr' && args[1] === 'close') close();
else fail(`unknown command "${args.slice(0, 2).join(' ')}"`);

// gh api graphql --hostname <host> -f owner=<owner> -f name=<name> -F number=<n> -f query=...
function view(): void {
  const host = args[args.indexOf('--hostname') + 1];
  const number = field('number');
  const pr = prs[`https://${host}/${field('owner')}/${field('name')}/pull/${number}`];
  if (!pr) fail(`Could not resolve to a PullRequest with the number of ${number}.`);
  console.log(JSON.stringify({ data: { repository: { pullRequest: ghView(pr) } } }));
}

// gh pr merge <n> --repo <host>/<owner>/<name> ...
function merge(): void {
  const repo = args[args.indexOf('--repo') + 1];
  const url = `https://${repo}/pull/${args[2]}`;
  const pr = prs[url];
  if (pr?.state !== 'open') fail(`Pull request ${repo}#${args[2]} is not open`);
  writeFileSync(file, JSON.stringify({ ...prs, [url]: { ...pr, state: 'merged' } }, null, 2));
}

// gh pr close <n> --repo <host>/<owner>/<name>
function close(): void {
  const repo = args[args.indexOf('--repo') + 1];
  const url = `https://${repo}/pull/${args[2]}`;
  const pr = prs[url];
  if (!pr || pr.state === 'merged') fail(`Pull request ${repo}#${args[2]} can't be closed`);
  writeFileSync(file, JSON.stringify({ ...prs, [url]: { ...pr, state: 'closed' } }, null, 2));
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
