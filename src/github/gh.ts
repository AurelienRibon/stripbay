import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { z } from 'zod';
import type { PrRef } from '../core/pr-rules';
import type { PrSnapshot } from '../core/prs';
import type { PrHost } from '../core/pr-sync';
import type { PrChecks, PrMergeable, PrReview, PrState } from '../core/types';

// Reads and merges pull requests with the GitHub CLI, which carries the owner's GitHub login.
// Binary: $DOCKET_GH, else `gh` in PATH, else where Homebrew puts it (a LaunchAgent has a bare PATH).

const HOMEBREW_PATHS = ['/opt/homebrew/bin/gh', '/usr/local/bin/gh'];
const VIEW_FIELDS = 'title,state,isDraft,mergeable,reviewDecision,statusCheckRollup,headRefOid';
const TIMEOUT_MS = 30_000;

export function ghHost(): PrHost {
  return {
    async view(pr) {
      const output = await gh(['pr', 'view', String(pr.number), ...repoOf(pr), '--json', VIEW_FIELDS]);
      return toSnapshot(View.parse(JSON.parse(output)));
    },
    // One commit on the default branch, titled like GitHub titles a squash: the pull request's title and
    // number. With --repo, gh leaves local branches alone: only the remote one is deleted.
    async merge(pr, read) {
      const subject = `${read.title} (#${pr.number})`;
      const options = ['--squash', '--subject', subject, '--delete-branch', '--match-head-commit', read.head];
      await gh(['pr', 'merge', String(pr.number), ...repoOf(pr), ...options]);
    },
  };
}

// Check runs report a status then a conclusion, commit statuses a single state.
const Check = z.object({
  status: z.string().nullish(),
  conclusion: z.string().nullish(),
  state: z.string().nullish(),
});

const View = z.object({
  title: z.string(),
  state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
  isDraft: z.boolean(),
  mergeable: z.string(),
  reviewDecision: z.string().nullish(),
  statusCheckRollup: z.array(Check).nullish(),
  headRefOid: z.string(),
});

const PASSED = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const RUNNING = new Set(['PENDING', 'EXPECTED']);

const REVIEWS: Record<string, PrReview> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes_requested',
  REVIEW_REQUIRED: 'review_required',
};
const MERGEABLE: Record<string, PrMergeable> = { MERGEABLE: 'mergeable', CONFLICTING: 'conflicting' };

function toSnapshot(view: z.infer<typeof View>): PrSnapshot {
  return {
    title: view.title,
    state: stateOf(view),
    checks: rollup(view.statusCheckRollup ?? []),
    review: REVIEWS[view.reviewDecision ?? ''] ?? 'none',
    mergeable: MERGEABLE[view.mergeable] ?? 'unknown',
    head: view.headRefOid,
  };
}

function stateOf(view: z.infer<typeof View>): PrState {
  if (view.state === 'MERGED') return 'merged';
  if (view.state === 'CLOSED') return 'closed';
  return view.isDraft ? 'draft' : 'open';
}

// One failure makes the CI red, else one check still running makes it pending.
function rollup(checks: z.infer<typeof Check>[]): PrChecks {
  const results = checks.map((check): PrChecks => {
    if (check.state) return PASSED.has(check.state) ? 'passing' : RUNNING.has(check.state) ? 'pending' : 'failing';
    if (check.status !== 'COMPLETED') return 'pending';
    return PASSED.has(check.conclusion ?? '') ? 'passing' : 'failing';
  });
  if (results.includes('failing')) return 'failing';
  if (results.includes('pending')) return 'pending';
  return results.length ? 'passing' : 'none';
}

function repoOf(pr: PrRef): string[] {
  return ['--repo', `${pr.host}/${pr.repo}`];
}

// Runs outside any repository, so gh never touches a local checkout. Rejects with gh's own message.
async function gh(args: string[]): Promise<string> {
  const binary = process.env.DOCKET_GH || Bun.which('gh') || HOMEBREW_PATHS.find((path) => existsSync(path));
  if (!binary) throw new Error('The GitHub CLI (gh) is not installed: Docket reads and merges pull requests with it');
  const child = Bun.spawn([binary, ...args], {
    cwd: tmpdir(),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: TIMEOUT_MS,
    env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(stderr.trim() || `gh ${args.slice(0, 2).join(' ')} failed with code ${code}`);
  return stdout;
}
