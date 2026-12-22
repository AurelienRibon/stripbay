import { z } from 'zod';
import { isUnmerged, parsePrUrl, type PrRef } from '../core/pr-rules';
import { HostNotReady, type PrHost } from '../core/pr-sync';
import type { PrSnapshot } from '../core/prs';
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
import { graphql, projectApi } from './cli';
import { endOfTrace, jobIdOf } from './job-log';

// Reads, merges and closes the merge requests of GitLab as the pull requests they are to Stripbay, with the GitLab
// CLI (cli.ts).

// One call says everything Stripbay shows and journals of a merge request.
const VIEW_QUERY = `query($path: ID!, $iid: String!) {
  project(fullPath: $path) {
    mergeRequest(iid: $iid) {
      title state draft conflicts detailedMergeStatus diffHeadSha sourceBranch mergeCommitSha
      approvedBy { nodes { username } }
      reviewers { nodes { mergeRequestInteraction { reviewState } } }
      headPipeline { status path jobs(statuses: FAILED, retried: false) { nodes { name allowFailure webPath } } }
      discussions(last: 100) { nodes { id resolvable resolved notes { nodes {
        id url system body author { username bot } position { filePath newLine oldLine }
      } } } }
    }
  }
}`;

// What the link of a merge request shows on hover: a few fields, quick to answer.
const BRIEF_QUERY = `query($path: ID!, $iid: String!) {
  project(fullPath: $path) {
    mergeRequest(iid: $iid) {
      title state draft conflicts detailedMergeStatus createdAt mergedAt closedAt
      author { username }
      diffStatsSummary { additions deletions }
      approvedBy { nodes { username } }
      reviewers { nodes { mergeRequestInteraction { reviewState } } }
      headPipeline { status }
    }
  }
}`;

export function glabHost(): PrHost {
  return {
    async find(repo, branch) {
      const query = new URLSearchParams({ state: 'opened', source_branch: branch, per_page: '1' });
      const [found] = z.array(Opened).parse(JSON.parse(await projectApi(repo, `/merge_requests?${query}`)));
      return found?.web_url ?? null;
    },
    // GitLab wants the target branch named. Squashed and its branch deleted when merged by hand too.
    async open(repo, branch, message) {
      const project = Project.parse(JSON.parse(await projectApi(repo, '')));
      const opened = await projectApi(repo, '/merge_requests', 'POST', {
        source_branch: branch,
        target_branch: project.default_branch,
        title: message.title,
        description: message.body,
        squash: 'true',
        remove_source_branch: 'true',
      });
      const { web_url: url } = Opened.parse(JSON.parse(opened));
      if (!parsePrUrl(url)) {
        throw new Error(`GitLab gave no merge request URL: ${url}`);
      }
      return url;
    },
    async edit(pr, message) {
      await projectApi(pr, pathOf(pr), 'PUT', { title: message.title, description: message.body });
    },
    // After a push, GitLab checks for conflicts again only once the merge request is read through its REST API: it is,
    // for the next read to say.
    async view(pr) {
      const snapshot = toSnapshot(pr, View.parse(await readMergeRequest(pr, VIEW_QUERY)));
      if (snapshot.mergeable === 'unknown' && isUnmerged(snapshot)) {
        await projectApi(pr, pathOf(pr)).catch(() => null);
      }
      return snapshot;
    },
    async brief(pr) {
      return toBrief(pr, BriefView.parse(await readMergeRequest(pr, BRIEF_QUERY)));
    },
    // One commit titled as on GitHub, with the "!12" GitLab links to the merge request. A project that makes merge
    // commits adds its own on top.
    async merge(pr, read) {
      const merging = projectApi(pr, `${pathOf(pr)}/merge`, 'PUT', {
        sha: read.head,
        squash: 'true',
        squash_commit_message: `${read.title} (!${pr.number})`,
        should_remove_source_branch: 'true',
      });
      await merging.catch((error: unknown) => refuseWithReason(pr, error));
    },
    // The branch stays, so the merge request can be reopened.
    async close(pr) {
      await projectApi(pr, pathOf(pr), 'PUT', { state_event: 'close' });
    },
    async failedLog(pr, check) {
      const job = jobIdOf(check.url);
      return job ? endOfTrace(await projectApi(pr, `/jobs/${job}/trace`)) : null;
    },
    async reply(pr, threadId, body) {
      await projectApi(pr, `${pathOf(pr)}/discussions/${threadId}/notes`, 'POST', { body });
    },
    async resolve(pr, threadId) {
      await projectApi(pr, `${pathOf(pr)}/discussions/${threadId}`, 'PUT', { resolved: 'true' });
    },
  };
}

// ------------------------------------------------------------------------------
// MARK: WHAT GITLAB ANSWERS
// ------------------------------------------------------------------------------

const Project = z.object({ default_branch: z.string() });

const Opened = z.object({ web_url: z.string() });

const MergeStatus = z.object({ detailed_merge_status: z.string() });

const Note = z.object({
  id: z.string(),
  url: z.string().nullish(),
  system: z.boolean(), // written by GitLab: an approval, a push
  body: z.string(),
  author: z.object({ username: z.string(), bot: z.boolean().nullish() }).nullish(), // null: the account was deleted
  position: z
    .object({ filePath: z.string().nullish(), newLine: z.number().nullish(), oldLine: z.number().nullish() })
    .nullish(),
});

// A comment is a discussion of one note, which nothing resolves. A thread is one that can be resolved.
const Discussion = z.object({
  id: z.string(),
  resolvable: z.boolean(),
  resolved: z.boolean(),
  notes: z.object({ nodes: z.array(Note) }),
});

const Job = z.object({ name: z.string(), allowFailure: z.boolean(), webPath: z.string().nullish() });

// What says where a merge request stands, in both reads.
const Standing = z.object({
  title: z.string(),
  state: z.string(),
  draft: z.boolean(),
  conflicts: z.boolean(),
  detailedMergeStatus: z.string().nullish(),
  approvedBy: z.object({ nodes: z.array(z.object({ username: z.string() })) }).nullish(),
  reviewers: z
    .object({
      nodes: z.array(z.object({ mergeRequestInteraction: z.object({ reviewState: z.string().nullish() }).nullish() })),
    })
    .nullish(),
});

const View = Standing.extend({
  diffHeadSha: z.string().nullish(), // null while GitLab prepares a merge request just opened
  sourceBranch: z.string(),
  mergeCommitSha: z.string().nullish(),
  headPipeline: z
    .object({ status: z.string(), path: z.string().nullish(), jobs: z.object({ nodes: z.array(Job) }).nullish() })
    .nullish(),
  discussions: z.object({ nodes: z.array(Discussion) }),
});

const BriefView = Standing.extend({
  createdAt: z.string(),
  mergedAt: z.string().nullish(),
  closedAt: z.string().nullish(),
  author: z.object({ username: z.string() }).nullish(),
  diffStatsSummary: z.object({ additions: z.number(), deletions: z.number() }).nullish(),
  headPipeline: z.object({ status: z.string() }).nullish(),
});

const Read = z.object({
  data: z.object({ project: z.object({ mergeRequest: z.unknown() }).nullish() }).nullish(),
});

// ------------------------------------------------------------------------------
// MARK: HELPERS
// ------------------------------------------------------------------------------

const PASSED = new Set(['SUCCESS', 'SKIPPED']);
const FAILED = new Set(['FAILED', 'CANCELED']);
// GitLab has not said yet whether it conflicts.
const CHECKING = new Set(['UNCHECKED', 'CHECKING', 'PREPARING', 'APPROVALS_SYNCING', 'CONFLICT']);
// GitLab tells a review in the words of its system notes, which it never translates. Its comments are notes too.
const VERDICTS: Record<string, PrVerdict> = {
  'approved this merge request': 'approved',
  'requested changes': 'changes_requested',
};
const GHOST = 'ghost'; // what GitLab calls the author of what a deleted account wrote

function toSnapshot(pr: PrRef, view: z.infer<typeof View>): PrSnapshot {
  const checks = checksOf(view.headPipeline?.status);
  return {
    title: view.title,
    state: stateOf(view),
    checks,
    review: reviewOf(view),
    mergeable: mergeableOf(view),
    head: view.diffHeadSha ?? '',
    headBranch: view.sourceBranch,
    mergeCommit: view.mergeCommitSha ?? null,
    failedChecks: checks === 'failing' ? failedChecksOf(pr, view) : [],
    feedback: view.discussions.nodes.flatMap(feedbackOf),
    threads: view.discussions.nodes.filter((discussion) => discussion.resolvable).map(toThread),
  };
}

function toBrief(pr: PrRef, view: z.infer<typeof BriefView>): PrBrief {
  return {
    url: pr.url,
    repo: pr.repo,
    number: pr.number,
    title: view.title,
    state: stateOf(view),
    checks: checksOf(view.headPipeline?.status),
    review: reviewOf(view),
    mergeable: mergeableOf(view),
    author: view.author?.username ?? GHOST,
    createdAt: view.createdAt,
    closedAt: view.mergedAt ?? view.closedAt ?? null,
    additions: view.diffStatsSummary?.additions ?? 0,
    deletions: view.diffStatsSummary?.deletions ?? 0,
  };
}

// "locked" is the moment GitLab merges it.
function stateOf(view: Pick<z.infer<typeof Standing>, 'state' | 'draft'>): PrReadState {
  if (view.state === 'merged' || view.state === 'closed') {
    return view.state;
  }
  return view.draft ? 'draft' : 'open';
}

// A pipeline that waits for a manual job still runs: someone has to start it.
function checksOf(pipeline: string | undefined): PrChecks {
  if (pipeline === undefined) {
    return 'none';
  }
  if (FAILED.has(pipeline)) {
    return 'failing';
  }
  return PASSED.has(pipeline) ? 'passing' : 'pending';
}

function reviewOf(view: z.infer<typeof Standing>): PrReview {
  const states = (view.reviewers?.nodes ?? []).map((reviewer) => reviewer.mergeRequestInteraction?.reviewState);
  if (states.includes('REQUESTED_CHANGES') || view.detailedMergeStatus === 'REQUESTED_CHANGES') {
    return 'changes_requested';
  }
  if (view.detailedMergeStatus === 'NOT_APPROVED') {
    return 'review_required';
  }
  return view.approvedBy?.nodes.length ? 'approved' : 'none';
}

// A conflict that `conflicts` denies is that of the commit before: GitLab has not checked the new one.
function mergeableOf(view: z.infer<typeof Standing>): PrMergeable {
  if (view.conflicts) {
    return 'conflicting';
  }
  return CHECKING.has(view.detailedMergeStatus ?? 'UNCHECKED') ? 'unknown' : 'mergeable';
}

// The jobs that made the pipeline fail, else the pipeline itself: canceled, or its configuration is wrong.
function failedChecksOf(pr: PrRef, { headPipeline }: z.infer<typeof View>): PrCheck[] {
  const page = (path: string | null | undefined) => (path ? `https://${pr.host}${path}` : null);
  const jobs = (headPipeline?.jobs?.nodes ?? []).filter((job) => !job.allowFailure);
  if (!jobs.length) {
    return [{ name: 'pipeline', url: page(headPipeline?.path) }];
  }
  return jobs.map((job) => ({ name: job.name, url: page(job.webPath) }));
}

// Each note someone wrote, and each verdict. GitLab does not say which notes were sent as one review: they come one
// by one, those of a thread with the thread (reviewId).
function feedbackOf(discussion: z.infer<typeof Discussion>): PrFeedback[] {
  return discussion.notes.nodes.flatMap((note): PrFeedback[] => {
    const verdict = note.system ? VERDICTS[note.body.trim()] : null;
    if (verdict === undefined) {
      return [];
    }
    return [
      {
        id: idOf(note.id),
        url: note.url ?? '',
        author: note.author?.username ?? GHOST,
        verdict,
        body: verdict || discussion.resolvable ? '' : note.body,
      },
    ];
  });
}

function toThread(discussion: z.infer<typeof Discussion>): PrThread {
  const notes = discussion.notes.nodes.filter((note) => !note.system);
  const position = notes[0]?.position;
  return {
    id: idOf(discussion.id),
    path: position?.filePath ?? '',
    line: position?.newLine ?? position?.oldLine ?? null,
    resolved: discussion.resolved,
    comments: notes.map((note) => ({
      author: note.author?.username ?? GHOST,
      bot: note.author?.bot ?? false,
      body: note.body,
      reviewId: idOf(note.id),
    })),
  };
}

// "gid://gitlab/DiffNote/1743" is 1743: a comment someone answers changes its type, never its number.
function idOf(globalId: string): string {
  return globalId.split('/').at(-1) ?? globalId;
}

async function readMergeRequest(pr: PrRef, query: string): Promise<unknown> {
  const answer = Read.parse(await graphql(pr.host, query, { path: pr.repo, iid: String(pr.number) }));
  const mergeRequest = answer.data?.project?.mergeRequest;
  if (!mergeRequest) {
    throw new Error(`GitLab has no merge request ${pr.repo}!${pr.number}, or glab may not read it`);
  }
  return mergeRequest;
}

// GitLab refuses a merge with "405 Method Not Allowed" and nothing else: what is missing is in the status of the
// merge request ("discussions not resolved"). And with the 401 of a login that expired when the account may not merge:
// the login still reads the merge request then.
async function refuseWithReason(pr: PrRef, error: unknown): Promise<never> {
  const loggedOut = error instanceof HostNotReady;
  if (!loggedOut && !(error instanceof Error && error.message.includes('(HTTP 405)'))) {
    throw error;
  }
  const read = MergeStatus.parse(JSON.parse(await projectApi(pr, pathOf(pr))));
  if (loggedOut) {
    throw new Error(`the account of glab may not merge into ${pr.repo}`);
  }
  throw new Error(`${read.detailed_merge_status.replaceAll('_', ' ')}: ${error.message}`);
}

function pathOf(pr: PrRef): string {
  return `/merge_requests/${pr.number}`;
}
