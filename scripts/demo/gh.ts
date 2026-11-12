#!/usr/bin/env bun
import { readFileSync, writeFileSync } from 'node:fs';
import type { PrSnapshot } from '../../src/core/prs';
import { demoPrsFile } from './prs';

// The GitHub CLI of the demo: answers `gh pr view` and `gh pr merge` from $DOCKET_HOME/demo-prs.json,
// so Docket reads and merges the demo pull requests without GitHub. Serve the demo with DOCKET_GH
// pointing here. Edit the JSON file to play GitHub: a CI turning green, a conflict fixed.

const [command, action, number] = Bun.argv.slice(2);
const repo = Bun.argv[Bun.argv.indexOf('--repo') + 1];
const file = demoPrsFile(process.env.DOCKET_HOME ?? '');
const prs: Record<string, PrSnapshot> = JSON.parse(readFileSync(file, 'utf8'));
const url = `https://${repo}/pull/${number}`;
const pr = prs[url];

if (command !== 'pr' || !pr) fail(`Could not resolve to a PullRequest with the number of ${number}.`);
else if (action === 'view') console.log(JSON.stringify(ghView(pr)));
else if (action === 'merge') merge(pr);
else fail(`unknown command "pr ${action}"`);

function merge(pr: PrSnapshot): void {
  if (pr.state !== 'open') fail(`Pull request ${repo}#${number} is not open`);
  writeFileSync(file, JSON.stringify({ ...prs, [url]: { ...pr, state: 'merged' } }, null, 2));
}

// What `gh pr view --json` prints for the snapshot.
function ghView(pr: PrSnapshot): object {
  const check = { passing: ['COMPLETED', 'SUCCESS'], failing: ['COMPLETED', 'FAILURE'], pending: ['IN_PROGRESS', ''] };
  const checks = pr.checks === 'none' ? [] : [check[pr.checks]];
  return {
    title: pr.title,
    state: pr.state === 'merged' ? 'MERGED' : pr.state === 'closed' ? 'CLOSED' : 'OPEN',
    isDraft: pr.state === 'draft',
    mergeable: pr.mergeable === 'unknown' ? 'UNKNOWN' : pr.mergeable.toUpperCase(),
    reviewDecision: pr.review === 'none' ? '' : pr.review.toUpperCase(),
    statusCheckRollup: checks.map(([status, conclusion]) => ({ __typename: 'CheckRun', status, conclusion })),
    headRefOid: pr.head,
  };
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
