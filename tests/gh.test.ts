import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { PrChecks } from '../src/core/types';
import { ghHost } from '../src/github/gh';
import { fakeGh as sharedFakeGh, OPEN_PR, tempDir, type FakeGh } from './helpers';

const PR = {
  url: 'https://github.com/acme/storm/pull/7',
  forge: 'github',
  host: 'github.com',
  repo: 'acme/storm',
  number: 7,
} as const;
const VIEW = {
  title: 'Fix the chart',
  state: 'OPEN',
  isDraft: false,
  mergeable: 'MERGEABLE',
  reviewDecision: null,
  headRefOid: 'abc123',
  headRefName: 'fix/chart',
  comments: { nodes: [] },
  reviews: { nodes: [] },
  reviewThreads: { nodes: [] },
};

// What GitHub answers to the read: the pull request, with the checks of its last commit.
function reply(view: object = {}, checks: object[] = []): object {
  const commits = { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: checks } } } }] };
  return { data: { repository: { pullRequest: { ...VIEW, ...view, commits } } } };
}

const previous = process.env.STRIPBAY_GH;
afterEach(() => {
  if (previous === undefined) delete process.env.STRIPBAY_GH;
  else process.env.STRIPBAY_GH = previous;
});

// Points Stripbay at a fake gh for the test.
function fakeGh(output: object | string, code = 0): FakeGh {
  const gh = sharedFakeGh(output, code);
  process.env.STRIPBAY_GH = gh.binary;
  return gh;
}

describe('gh', () => {
  test('reads a pull request by repository and number', async () => {
    const gh = fakeGh(reply({ reviewDecision: 'APPROVED' }));
    expect(await ghHost().view(PR)).toEqual({
      title: 'Fix the chart',
      state: 'open',
      checks: 'none',
      review: 'approved',
      mergeable: 'mergeable',
      head: 'abc123',
      headBranch: 'fix/chart',
      mergeCommit: null,
      failedChecks: [],
      feedback: [],
      threads: [],
    });
    expect(gh.calls()[0]).toStartWith(
      'api graphql --hostname github.com -f owner=acme -f name=storm -F number=7 -f query=query(',
    );
  });

  test.each([
    [
      'a draft with a conflict',
      { isDraft: true, mergeable: 'CONFLICTING' },
      { state: 'draft', mergeable: 'conflicting' },
    ],
    ['a merged one', { state: 'MERGED', mergeable: 'UNKNOWN' }, { state: 'merged', mergeable: 'unknown' }],
    ['a closed one', { state: 'CLOSED' }, { state: 'closed', review: 'none' }],
    ['changes requested', { reviewDecision: 'CHANGES_REQUESTED' }, { review: 'changes_requested' }],
  ])('reads %s', async (_name, view, expected) => {
    fakeGh(reply(view));
    expect(await ghHost().view(PR)).toMatchObject(expected);
  });

  test.each<[PrChecks, object[]]>([
    ['passing', [run('a', 'SUCCESS'), run('b', 'SKIPPED'), run('c', 'NEUTRAL'), { context: 'd', state: 'SUCCESS' }]],
    ['pending', [run('a', 'SUCCESS'), { name: 'b', status: 'IN_PROGRESS', conclusion: null }]],
    ['pending', [{ context: 'a', state: 'PENDING' }]],
    ['failing', [run('a', 'SUCCESS'), run('b', 'FAILURE'), { name: 'c', status: 'QUEUED', conclusion: null }]],
    ['failing', [run('a', 'CANCELLED')]],
    ['failing', [{ context: 'a', state: 'ERROR' }]],
    ['passing', [run('a', 'FAILURE', '2026-01-01T10:00:00Z'), run('a', 'SUCCESS', '2026-01-01T10:05:00Z')]],
  ])('rolls the checks up as %s', async (expected, checks) => {
    fakeGh(reply({}, checks));
    expect((await ghHost().view(PR)).checks).toBe(expected);
  });

  test('names the checks that failed, and reads the reviews, their threads and the comments that were posted', async () => {
    const review = { id: 'R1', url: `${PR.url}#pullrequestreview-1`, author: { login: 'ada' }, body: 'Split it' };
    const comment = { id: 'C1', url: `${PR.url}#issuecomment-1`, author: null, body: 'Any news?' };
    const checks = [
      { ...run('test', 'FAILURE'), detailsUrl: 'https://ci/test' },
      run('lint', 'SUCCESS'),
      { context: 'deploy', state: 'FAILURE', targetUrl: null },
    ];
    const reviews = [
      { ...review, state: 'CHANGES_REQUESTED' },
      { ...review, id: 'R2', state: 'PENDING' },
      { ...review, id: 'R3', state: 'DISMISSED' },
    ];
    const said = (login: string, type: string, body: string, reviewId: string | null) => ({
      body,
      author: { login, __typename: type },
      pullRequestReview: reviewId ? { id: reviewId } : null,
    });
    const threads = [
      {
        id: 'T1',
        isResolved: false,
        path: 'src/chart.ts',
        line: 12,
        comments: { nodes: [said('ada', 'User', 'Here', 'R1'), said('me', 'User', 'Claude here 👋 Done.', 'R9')] },
      },
      {
        id: 'T2',
        isResolved: true,
        path: 'src/axis.ts',
        line: null,
        comments: { nodes: [said('copilot', 'Bot', 'And here', null)] },
      },
    ];
    const view = { reviews: { nodes: reviews }, comments: { nodes: [comment] }, reviewThreads: { nodes: threads } };
    fakeGh(reply(view, checks));
    expect(await ghHost().view(PR)).toMatchObject({
      failedChecks: [
        { name: 'test', url: 'https://ci/test' },
        { name: 'deploy', url: null },
      ],
      feedback: [
        { id: 'R1', author: 'ada', verdict: 'changes_requested', body: 'Split it' },
        { id: 'C1', url: `${PR.url}#issuecomment-1`, author: 'ghost', verdict: null, body: 'Any news?' },
      ],
      threads: [
        {
          id: 'T1',
          path: 'src/chart.ts',
          line: 12,
          resolved: false,
          comments: [
            { author: 'ada', bot: false, body: 'Here', reviewId: 'R1' },
            { author: 'me', bot: false, body: 'Claude here 👋 Done.', reviewId: 'R9' },
          ],
        },
        {
          id: 'T2',
          path: 'src/axis.ts',
          line: null,
          resolved: true,
          comments: [{ author: 'copilot', bot: true, body: 'And here', reviewId: null }],
        },
      ],
    });
  });

  test('briefs a pull request for the tooltip of its link, with a few fields only', async () => {
    const view = {
      title: 'Fix the chart',
      state: 'MERGED',
      isDraft: false,
      mergeable: 'UNKNOWN',
      reviewDecision: 'APPROVED',
      createdAt: '2026-01-01T10:00:00Z',
      mergedAt: '2026-01-02T10:00:00Z',
      closedAt: '2026-01-02T10:00:00Z',
      additions: 120,
      deletions: 34,
      author: { login: 'ada' },
      commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] },
    };
    const gh = fakeGh({ data: { repository: { pullRequest: view } } });
    expect(await ghHost().brief(PR)).toEqual({
      url: PR.url,
      repo: 'acme/storm',
      number: 7,
      title: 'Fix the chart',
      state: 'merged',
      checks: 'passing',
      review: 'approved',
      mergeable: 'unknown',
      author: 'ada',
      createdAt: '2026-01-01T10:00:00Z',
      closedAt: '2026-01-02T10:00:00Z',
      additions: 120,
      deletions: 34,
    });
    expect(gh.calls()[0]).toStartWith('api graphql --hostname github.com -f owner=acme -f name=storm -F number=7');
    expect(gh.calls()[0]).not.toContain('reviewThreads');
  });

  test.each<[PrChecks, string | null]>([
    ['none', null],
    ['pending', 'EXPECTED'],
    ['failing', 'ERROR'],
  ])('briefs the checks as %s', async (expected, state) => {
    const view = {
      ...VIEW,
      createdAt: '2026-01-01T10:00:00Z',
      additions: 1,
      deletions: 0,
      author: null,
      commits: { nodes: [{ commit: { statusCheckRollup: state ? { state } : null } }] },
    };
    fakeGh({ data: { repository: { pullRequest: view } } });
    expect(await ghHost().brief(PR)).toMatchObject({ checks: expected, author: 'ghost', closedAt: null });
  });

  test('squashes under the title of the pull request, at the commit it read, away from any checkout', async () => {
    const gh = fakeGh('');
    await ghHost().merge(PR, { ...OPEN_PR, title: 'Fix the chart', head: 'abc123' });
    expect(gh.calls()).toEqual([
      'pr merge 7 --repo github.com/acme/storm --squash --subject Fix the chart (#7) --delete-branch --match-head-commit abc123',
    ]);
    expect(gh.cwd()).not.toBe(process.cwd());
  });

  test('closes without deleting the branch, away from any checkout', async () => {
    const gh = fakeGh('');
    await ghHost().close(PR);
    expect(gh.calls()).toEqual(['pr close 7 --repo github.com/acme/storm']);
    expect(gh.cwd()).not.toBe(process.cwd());
  });

  test('reads the end of the log of a failed GitHub Actions job, up to its last error', async () => {
    const log = [
      '2026-01-01T10:00:00.1234567Z ##[group]Run bun test',
      '2026-01-01T10:00:01.1234567Z \x1b[31mexpect(received).toBe(expected)\x1b[0m\r',
      '2026-01-01T10:00:02.1234567Z ##[error]Process completed with exit code 1.',
      '2026-01-01T10:00:03.1234567Z Post job cleanup.',
    ].join('\n');
    const gh = fakeGh(log);
    const check = { name: 'test', url: 'https://github.com/acme/storm/actions/runs/7731/job/21544' };
    expect(await ghHost().failedLog(PR, check)).toBe(
      '##[group]Run bun test\nexpect(received).toBe(expected)\n##[error]Process completed with exit code 1.',
    );
    expect(gh.calls()).toEqual([
      'api --hostname github.com --allow-escape-sequences repos/acme/storm/actions/jobs/21544/logs',
    ]);
    expect(await ghHost().failedLog(PR, { name: 'deploy', url: 'https://ci.example.com/42' })).toBeNull();
    expect(await ghHost().failedLog(PR, { name: 'lint', url: null })).toBeNull();
  });

  test('answers in a review thread and resolves it, by its GitHub id', async () => {
    const gh = fakeGh('{}');
    await ghHost().reply(PR, 'T1', 'Claude here 👋 Done.');
    await ghHost().resolve(PR, 'T1');
    const [reply, resolve] = gh.calls();
    expect(reply).toStartWith('api graphql --hostname github.com -f thread=T1 -f body=Claude here 👋 Done. -f query=');
    expect(reply).toContain('addPullRequestReviewThreadReply');
    expect(resolve).toStartWith('api graphql --hostname github.com -f thread=T1 -f query=');
    expect(resolve).toContain('resolveReviewThread');
  });

  test('fails with what gh says, or that gh is missing', async () => {
    fakeGh('GraphQL: Could not resolve to a PullRequest with the number of 7.', 1);
    expect(ghHost().view(PR)).rejects.toThrow('Could not resolve to a PullRequest');
    process.env.STRIPBAY_GH = join(tempDir(), 'missing-gh');
    expect(ghHost().view(PR)).rejects.toThrow('not installed (brew install gh, then gh auth login)');
  });

  test('says how to log in when gh wants a login', async () => {
    fakeGh('To get started with GitHub CLI, please run:  gh auth login', 4);
    expect(ghHost().view(PR)).rejects.toThrow('The GitHub CLI (gh) is not logged in (gh auth login)');
  });
});

function run(name: string, conclusion: string, startedAt?: string): object {
  return { name, status: 'COMPLETED', conclusion, startedAt };
}
