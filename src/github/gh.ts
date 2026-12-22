import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { z } from 'zod';
import { parsePrUrl, type PrMessage, type PrRef } from '../core/pr-rules';
import type { PrSnapshot } from '../core/prs';
import type { PrHost, RepoRef } from '../core/pr-sync';
import { endOfFailedLog, jobIdOf } from './job-log';
import type {
  PrBrief,
  PrCheck,
  PrChecks,
  PrFeedback,
  PrMergeable,
  PrReadState,
  PrReview,
  PrThread,
  PrVerdict,
} from '../core/types';

// Reads, merges and closes pull requests with the GitHub CLI, which carries the owner's GitHub login.
// Binary: $STRIPBAY_GH, else `gh` in PATH, else where Homebrew puts it (a LaunchAgent has a bare PATH).

const HOMEBREW_PATHS = ['/opt/homebrew/bin/gh', '/usr/local/bin/gh'];
const TIMEOUT_MS = 30_000;

// One call says everything Stripbay shows and journals of a pull request.
const VIEW_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      title state isDraft mergeable reviewDecision headRefOid headRefName mergeCommit { oid }
      comments(last: 50) { nodes { id url body author { login } } }
      reviews(last: 50) { nodes { id url state body author { login } } }
      reviewThreads(first: 100) { nodes { id isResolved path line comments(first: 50) { nodes {
        body author { login __typename } pullRequestReview { id }
      } } } }
      commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
        ... on CheckRun { name status conclusion detailsUrl startedAt }
        ... on StatusContext { context state targetUrl createdAt }
      } } } } } }
    }
  }
}`;

// What the link of a pull request shows on hover: a few fields, quick to answer.
const BRIEF_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      title state isDraft mergeable reviewDecision createdAt mergedAt closedAt additions deletions
      author { login }
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
    }
  }
}`;

const REPLY_MUTATION = `mutation($thread: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $thread, body: $body }) { comment { id } }
}`;

const RESOLVE_MUTATION = `mutation($thread: ID!) {
  resolveReviewThread(input: { threadId: $thread }) { thread { id } }
}`;

// No call to gh works until the owner sets it up. The message says how.
export class GhNotReady extends Error {}

export function ghHost(): PrHost {
  return {
    async find(repo, branch) {
      const options = ['--head', branch, '--state', 'open', '--json', 'url', '--limit', '1'];
      const [found] = Found.parse(JSON.parse(await gh(['pr', 'list', ...repoOf(repo), ...options])));
      return found?.url ?? null;
    },
    // With --head, gh opens the pull request of a branch already pushed and touches no checkout.
    async open(repo, branch, message) {
      const output = await gh(['pr', 'create', ...repoOf(repo), '--head', branch, ...messageOf(message)]);
      const url = output.trim().split('\n').at(-1) ?? '';
      if (!parsePrUrl(url)) throw new Error(`gh pr create gave no pull request URL: ${output.trim()}`);
      return url;
    },
    async edit(pr, message) {
      await gh(['pr', 'edit', String(pr.number), ...repoOf(pr), ...messageOf(message)]);
    },
    async view(pr) {
      return toSnapshot(Reply.parse(await readPr(pr, VIEW_QUERY)).data.repository.pullRequest);
    },
    async brief(pr) {
      return toBrief(pr, BriefReply.parse(await readPr(pr, BRIEF_QUERY)).data.repository.pullRequest);
    },
    // One commit on the default branch, titled like GitHub titles a squash: the pull request's title and
    // number. With --repo, gh leaves local branches alone: only the remote one is deleted.
    async merge(pr, read) {
      const subject = `${read.title} (#${pr.number})`;
      const options = ['--squash', '--subject', subject, '--delete-branch', '--match-head-commit', read.head];
      await gh(['pr', 'merge', String(pr.number), ...repoOf(pr), ...options]);
    },
    // No --delete-branch: the branch stays, so the pull request can be reopened.
    async close(pr) {
      await gh(['pr', 'close', String(pr.number), ...repoOf(pr)]);
    },
    // GitHub Actions only: the job is over once its check failed, whatever the rest of its run does. A log has
    // colors, which gh prints only when asked to.
    async failedLog(pr, check) {
      const job = jobIdOf(check.url);
      if (!job) return null;
      const path = `repos/${pr.repo}/actions/jobs/${job}/logs`;
      return endOfFailedLog(await gh(['api', '--hostname', pr.host, '--allow-escape-sequences', path]));
    },
    async reply(pr, threadId, body) {
      await mutate(pr, REPLY_MUTATION, { thread: threadId, body });
    },
    async resolve(pr, threadId) {
      await mutate(pr, RESOLVE_MUTATION, { thread: threadId });
    },
  };
}

// Check runs report a status then a conclusion and have a name, commit statuses a single state and a context.
const Check = z.object({
  name: z.string().nullish(),
  status: z.string().nullish(),
  conclusion: z.string().nullish(),
  detailsUrl: z.string().nullish(),
  startedAt: z.string().nullish(),
  context: z.string().nullish(),
  state: z.string().nullish(),
  targetUrl: z.string().nullish(),
  createdAt: z.string().nullish(),
});

const Found = z.array(z.object({ url: z.string() }));

const Author = z.object({ login: z.string(), __typename: z.string().nullish() }).nullish(); // null: the account was deleted

const Thread = z.object({
  id: z.string(),
  isResolved: z.boolean(),
  path: z.string().nullish(),
  line: z.number().nullish(),
  comments: z.object({
    nodes: z.array(
      z.object({ body: z.string(), author: Author, pullRequestReview: z.object({ id: z.string() }).nullish() }),
    ),
  }),
});

const View = z.object({
  title: z.string(),
  state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
  isDraft: z.boolean(),
  mergeable: z.string(),
  reviewDecision: z.string().nullish(),
  headRefOid: z.string(),
  headRefName: z.string(),
  mergeCommit: z.object({ oid: z.string() }).nullish(),
  comments: z.object({
    nodes: z.array(z.object({ id: z.string(), url: z.string(), body: z.string(), author: Author })),
  }),
  reviews: z.object({
    nodes: z.array(z.object({ id: z.string(), url: z.string(), state: z.string(), body: z.string(), author: Author })),
  }),
  reviewThreads: z.object({ nodes: z.array(Thread) }),
  commits: z.object({
    nodes: z.array(
      z.object({
        commit: z.object({ statusCheckRollup: z.object({ contexts: z.object({ nodes: z.array(Check) }) }).nullish() }),
      }),
    ),
  }),
});

const Reply = z.object({ data: z.object({ repository: z.object({ pullRequest: View }) }) });

const BriefView = View.pick({ title: true, state: true, isDraft: true, mergeable: true, reviewDecision: true }).extend({
  createdAt: z.string(),
  mergedAt: z.string().nullish(),
  closedAt: z.string().nullish(),
  additions: z.number(),
  deletions: z.number(),
  author: Author,
  commits: z.object({
    nodes: z.array(z.object({ commit: z.object({ statusCheckRollup: z.object({ state: z.string() }).nullish() }) })),
  }),
});

const BriefReply = z.object({ data: z.object({ repository: z.object({ pullRequest: BriefView }) }) });

type Outcome = 'passing' | 'pending' | 'failing';

const PASSED = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const RUNNING = new Set(['PENDING', 'EXPECTED']);

const REVIEWS: Record<string, PrReview> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes_requested',
  REVIEW_REQUIRED: 'review_required',
};
// A review not submitted yet, or dismissed, says nothing.
const VERDICTS: Record<string, PrVerdict> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes_requested',
  COMMENTED: 'commented',
};
const MERGEABLE: Record<string, PrMergeable> = { MERGEABLE: 'mergeable', CONFLICTING: 'conflicting' };
const GHOST = 'ghost';
const BOT = 'Bot'; // what GitHub calls the author of what an app wrote

function toSnapshot(view: z.infer<typeof View>): PrSnapshot {
  const checks = latestRuns(view.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? []);
  return {
    title: view.title,
    state: stateOf(view),
    checks: rollup(checks.map(outcomeOf)),
    review: REVIEWS[view.reviewDecision ?? ''] ?? 'none',
    mergeable: MERGEABLE[view.mergeable] ?? 'unknown',
    head: view.headRefOid,
    headBranch: view.headRefName,
    mergeCommit: view.mergeCommit?.oid ?? null,
    failedChecks: checks.filter((check) => outcomeOf(check) === 'failing').map(toFailedCheck),
    feedback: feedbackOf(view),
    threads: view.reviewThreads.nodes.map(toThread),
  };
}

// GitHub sums up the checks of the last commit in one state, which reads like that of a commit status.
function toBrief(pr: PrRef, view: z.infer<typeof BriefView>): PrBrief {
  const rollup = view.commits.nodes[0]?.commit.statusCheckRollup?.state;
  return {
    url: pr.url,
    repo: pr.repo,
    number: pr.number,
    title: view.title,
    state: stateOf(view),
    checks: rollup ? outcomeOf({ state: rollup }) : 'none',
    review: REVIEWS[view.reviewDecision ?? ''] ?? 'none',
    mergeable: MERGEABLE[view.mergeable] ?? 'unknown',
    author: view.author?.login ?? GHOST,
    createdAt: view.createdAt,
    closedAt: view.mergedAt ?? view.closedAt ?? null,
    additions: view.additions,
    deletions: view.deletions,
  };
}

function stateOf(view: Pick<z.infer<typeof View>, 'state' | 'isDraft'>): PrReadState {
  if (view.state === 'MERGED') return 'merged';
  if (view.state === 'CLOSED') return 'closed';
  return view.isDraft ? 'draft' : 'open';
}

// A check run again leaves its previous runs under the same name: only the latest one counts.
function latestRuns(checks: z.infer<typeof Check>[]): z.infer<typeof Check>[] {
  const latest = new Map<string, z.infer<typeof Check>>();
  for (const check of checks) {
    const previous = latest.get(nameOf(check));
    if (!previous || startOf(check) >= startOf(previous)) latest.set(nameOf(check), check);
  }
  return [...latest.values()];
}

function outcomeOf(check: z.infer<typeof Check>): Outcome {
  if (check.state) return PASSED.has(check.state) ? 'passing' : RUNNING.has(check.state) ? 'pending' : 'failing';
  if (check.status !== 'COMPLETED') return 'pending';
  return PASSED.has(check.conclusion ?? '') ? 'passing' : 'failing';
}

// One failure makes the CI red, else one check still running makes it pending.
function rollup(outcomes: Outcome[]): PrChecks {
  if (outcomes.includes('failing')) return 'failing';
  if (outcomes.includes('pending')) return 'pending';
  return outcomes.length ? 'passing' : 'none';
}

function toFailedCheck(check: z.infer<typeof Check>): PrCheck {
  return { name: nameOf(check), url: check.detailsUrl ?? check.targetUrl ?? null };
}

function nameOf(check: z.infer<typeof Check>): string {
  return check.name ?? check.context ?? '';
}

function startOf(check: z.infer<typeof Check>): string {
  return check.startedAt ?? check.createdAt ?? '';
}

// The reviews, then the comments of the conversation.
function feedbackOf(view: z.infer<typeof View>): PrFeedback[] {
  const reviews = view.reviews.nodes.flatMap((review): PrFeedback[] => {
    const verdict = VERDICTS[review.state];
    if (!verdict) return [];
    return [{ id: review.id, url: review.url, author: review.author?.login ?? GHOST, verdict, body: review.body }];
  });
  const comments = view.comments.nodes.map((comment): PrFeedback => ({
    id: comment.id,
    url: comment.url,
    author: comment.author?.login ?? GHOST,
    verdict: null,
    body: comment.body,
  }));
  return [...reviews, ...comments];
}

function toThread(thread: z.infer<typeof Thread>): PrThread {
  return {
    id: thread.id,
    path: thread.path ?? '',
    line: thread.line ?? null,
    resolved: thread.isResolved,
    comments: thread.comments.nodes.map((comment) => ({
      author: comment.author?.login ?? GHOST,
      bot: comment.author?.__typename === BOT,
      body: comment.body,
      reviewId: comment.pullRequestReview?.id ?? null,
    })),
  };
}

// Runs a read of the pull request: the query gets its owner, name and number.
async function readPr(pr: PrRef, query: string): Promise<unknown> {
  const [owner = '', name = ''] = pr.repo.split('/');
  const variables = ['-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${pr.number}`];
  return JSON.parse(await gh(['api', 'graphql', '--hostname', pr.host, ...variables, '-f', `query=${query}`]));
}

async function mutate(pr: PrRef, query: string, variables: Record<string, string>): Promise<void> {
  const fields = Object.entries(variables).flatMap(([name, value]) => ['-f', `${name}=${value}`]);
  await gh(['api', 'graphql', '--hostname', pr.host, ...fields, '-f', `query=${query}`]);
}

function repoOf(repo: RepoRef): string[] {
  return ['--repo', `${repo.host}/${repo.repo}`];
}

function messageOf(message: PrMessage): string[] {
  return ['--title', message.title, '--body', message.body];
}

// The GitHub CLI Stripbay runs, null when none is installed.
export function ghBinary(): string | null {
  return process.env.STRIPBAY_GH || Bun.which('gh') || HOMEBREW_PATHS.find((path) => existsSync(path)) || null;
}

const NOT_INSTALLED = 'The GitHub CLI (gh) is not installed (brew install gh, then gh auth login)';
const NOT_LOGGED_IN = 'The GitHub CLI (gh) is not logged in (gh auth login)';
const LOGGED_OUT_CODE = 4; // gh help exit-codes

// Runs outside any repository, so gh never touches a local checkout. Rejects with gh's own message, or GhNotReady.
async function gh(args: string[]): Promise<string> {
  const binary = ghBinary();
  if (!binary || !existsSync(binary)) throw new GhNotReady(NOT_INSTALLED);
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
  if (code === LOGGED_OUT_CODE) throw new GhNotReady(NOT_LOGGED_IN);
  if (code !== 0) throw new Error(stderr.trim() || `gh ${args.slice(0, 2).join(' ')} failed with code ${code}`);
  return stdout;
}
