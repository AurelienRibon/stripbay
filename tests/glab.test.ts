import { afterEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEMO_PRS, demoPrsFile } from '../scripts/demo/prs';
import type { PrChecks } from '../src/core/types';
import { glabKnows } from '../src/gitlab/cli';
import { glabHost } from '../src/gitlab/glab';
import { fakeGh, linkScript, OPEN_PR, tempDir, type FakeGh } from './helpers';

const PR = {
  url: 'https://git.acme.dev/acme/web/storm/-/merge_requests/7',
  forge: 'gitlab',
  host: 'git.acme.dev',
  repo: 'acme/web/storm',
  number: 7,
} as const;
const PROJECT = 'projects/acme%2Fweb%2Fstorm';
const DEMO_GLAB = join(import.meta.dir, '../scripts/demo/glab.ts');
const VIEW = {
  title: 'Fix the chart',
  state: 'opened',
  draft: false,
  conflicts: false,
  detailedMergeStatus: 'MERGEABLE',
  diffHeadSha: 'abc123',
  sourceBranch: 'fix/chart',
  mergeCommitSha: null,
  approvedBy: { nodes: [] },
  reviewers: { nodes: [] },
  headPipeline: null,
  discussions: { nodes: [] },
};

const previous = process.env.STRIPBAY_GLAB;
afterEach(() => {
  process.env.STRIPBAY_GLAB = previous;
});

// Points Stripbay at a fake glab for the test.
function fakeGlab(output: object | string, code = 0): FakeGh {
  const glab = fakeGh(output, code);
  process.env.STRIPBAY_GLAB = glab.binary;
  return glab;
}

// What GitLab answers to the read of a merge request.
function reply(view: object = {}): object {
  return { data: { project: { mergeRequest: { ...VIEW, ...view } } } };
}

function pipeline(status: string, jobs: object[] = []): object {
  return { headPipeline: { status, path: '/acme/web/storm/-/pipelines/41', jobs: { nodes: jobs } } };
}

describe('glab', () => {
  test('reads a merge request by project and number', async () => {
    const glab = fakeGlab(reply({ approvedBy: { nodes: [{ username: 'ada' }] } }));
    expect(await glabHost().view(PR)).toEqual({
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
    expect(glab.calls()[0]).toStartWith(
      'api --hostname git.acme.dev graphql --raw-field path=acme/web/storm --raw-field iid=7 --raw-field query=query(',
    );
    expect(glab.cwd()).not.toBe(process.cwd());
  });

  test.each([
    ['a draft', { draft: true, detailedMergeStatus: 'DRAFT_STATUS' }, { state: 'draft', mergeable: 'mergeable' }],
    ['a conflict', { conflicts: true, detailedMergeStatus: 'CONFLICT' }, { mergeable: 'conflicting' }],
    [
      'one not checked yet',
      { detailedMergeStatus: 'PREPARING', diffHeadSha: null },
      { mergeable: 'unknown', head: '' },
    ],
    ['a merged one', { state: 'merged', mergeCommitSha: 'def' }, { state: 'merged', mergeCommit: 'def' }],
    ['a closed one', { state: 'closed' }, { state: 'closed', review: 'none' }],
    ['one that needs an approval', { detailedMergeStatus: 'NOT_APPROVED' }, { review: 'review_required' }],
    [
      'changes requested',
      { reviewers: { nodes: [{ mergeRequestInteraction: { reviewState: 'REQUESTED_CHANGES' } }] } },
      { review: 'changes_requested' },
    ],
  ])('reads %s', async (_name, view, expected) => {
    fakeGlab(reply(view));
    expect(await glabHost().view(PR)).toMatchObject(expected);
  });

  test('has GitLab check for conflicts again after a push, which it does not do by itself', async () => {
    const glab = fakeGlab(reply({ conflicts: false, detailedMergeStatus: 'CONFLICT' }));
    expect((await glabHost().view(PR)).mergeable).toBe('unknown');
    expect(glab.calls()[1]).toBe(`api --hostname git.acme.dev ${PROJECT}/merge_requests/7 --method GET`);
    const merged = fakeGlab(reply({ state: 'merged', detailedMergeStatus: 'UNCHECKED' }));
    await glabHost().view(PR);
    expect(merged.calls()).toHaveLength(1);
  });

  test.each<[PrChecks, string]>([
    ['passing', 'SUCCESS'],
    ['passing', 'SKIPPED'],
    ['pending', 'RUNNING'],
    ['pending', 'MANUAL'],
    ['failing', 'FAILED'],
    ['failing', 'CANCELED'],
  ])('reads the pipeline as %s when it is %s', async (expected, status) => {
    fakeGlab(reply(pipeline(status)));
    expect((await glabHost().view(PR)).checks).toBe(expected);
  });

  test('names the jobs that failed the pipeline, or the pipeline when none did', async () => {
    const jobs = [
      { name: 'test', allowFailure: false, webPath: '/acme/web/storm/-/jobs/93' },
      { name: 'lint', allowFailure: true, webPath: '/acme/web/storm/-/jobs/94' },
    ];
    fakeGlab(reply(pipeline('FAILED', jobs)));
    expect((await glabHost().view(PR)).failedChecks).toEqual([
      { name: 'test', url: 'https://git.acme.dev/acme/web/storm/-/jobs/93' },
    ]);
    fakeGlab(reply(pipeline('CANCELED')));
    expect((await glabHost().view(PR)).failedChecks).toEqual([
      { name: 'pipeline', url: 'https://git.acme.dev/acme/web/storm/-/pipelines/41' },
    ]);
  });

  test('reads the verdicts, the comments and the threads, whose notes come with them', async () => {
    const note = (id: string, body: string, more: object = {}) => ({
      id: `gid://gitlab/Note/${id}`,
      url: `${PR.url}#note_${id}`,
      system: false,
      body,
      author: { username: 'ada', bot: false },
      ...more,
    });
    const discussion = (id: string, resolvable: boolean, ...notes: object[]) => ({
      id: `gid://gitlab/Discussion/${id}`,
      resolvable,
      resolved: false,
      notes: { nodes: notes },
    });
    const position = { filePath: 'src/chart.ts', newLine: null, oldLine: 12 };
    const nodes = [
      discussion('a1', false, note('1', 'requested changes', { system: true })),
      discussion('a2', false, note('2', 'added 1 commit', { system: true })),
      discussion('a3', false, note('3', 'Any news?', { author: null })),
      discussion(
        'a4',
        true,
        note('4', 'Here', { position, id: 'gid://gitlab/DiffNote/4' }),
        note('5', 'changed this line', { system: true }),
      ),
    ];
    fakeGlab(reply({ discussions: { nodes } }));
    expect(await glabHost().view(PR)).toMatchObject({
      feedback: [
        { id: '1', url: `${PR.url}#note_1`, author: 'ada', verdict: 'changes_requested', body: '' },
        { id: '3', url: `${PR.url}#note_3`, author: 'ghost', verdict: null, body: 'Any news?' },
        { id: '4', url: `${PR.url}#note_4`, author: 'ada', verdict: null, body: '' },
      ],
      threads: [
        {
          id: 'a4',
          path: 'src/chart.ts',
          line: 12,
          resolved: false,
          comments: [{ author: 'ada', bot: false, body: 'Here', reviewId: '4' }],
        },
      ],
    });
  });

  test('briefs a merge request for the tooltip of its link', async () => {
    const view = {
      ...pipeline('SUCCESS'),
      state: 'merged',
      createdAt: '2026-01-01T10:00:00Z',
      mergedAt: '2026-01-02T10:00:00Z',
      closedAt: null,
      author: { username: 'ada' },
      diffStatsSummary: { additions: 120, deletions: 34 },
    };
    const glab = fakeGlab(reply(view));
    expect(await glabHost().brief(PR)).toEqual({
      url: PR.url,
      repo: 'acme/web/storm',
      number: 7,
      title: 'Fix the chart',
      state: 'merged',
      checks: 'passing',
      review: 'none',
      mergeable: 'mergeable',
      author: 'ada',
      createdAt: '2026-01-01T10:00:00Z',
      closedAt: '2026-01-02T10:00:00Z',
      additions: 120,
      deletions: 34,
    });
    expect(glab.calls()[0]).not.toContain('discussions');
  });

  test('squashes under the title of the merge request, at the commit it read', async () => {
    const glab = fakeGlab('{}');
    await glabHost().merge(PR, { ...OPEN_PR, title: 'Fix the chart', head: 'abc123' });
    expect(glab.calls()).toEqual([
      `api --hostname git.acme.dev ${PROJECT}/merge_requests/7/merge --method PUT --raw-field sha=abc123 ` +
        '--raw-field squash=true --raw-field squash_commit_message=Fix the chart (!7) ' +
        '--raw-field should_remove_source_branch=true',
    ]);
  });

  test('tells an account that may not merge from a login that expired: GitLab says 401 of both', async () => {
    const dir = tempDir();
    linkScript(join(dir, 'glab'), MAY_NOT_MERGE);
    process.env.STRIPBAY_GLAB = join(dir, 'glab');
    await expect(glabHost().merge(PR, OPEN_PR)).rejects.toThrow(
      'the account of glab may not merge into acme/web/storm',
    );
    fakeGlab('glab: 401 Unauthorized (HTTP 401)', 1);
    await expect(glabHost().merge(PR, OPEN_PR)).rejects.toThrow('is not logged in to git.acme.dev');
  });

  test('closes, answers in a discussion and resolves it', async () => {
    const glab = fakeGlab('{}');
    await glabHost().close(PR);
    await glabHost().reply(PR, 'a4', '@ada Done.');
    await glabHost().resolve(PR, 'a4');
    const at = `api --hostname git.acme.dev ${PROJECT}/merge_requests/7`;
    expect(glab.calls()).toEqual([
      `${at} --method PUT --raw-field state_event=close`,
      `${at}/discussions/a4/notes --method POST --raw-field body=@ada Done.`,
      `${at}/discussions/a4 --method PUT --raw-field resolved=true`,
    ]);
  });

  test('reads the end of the log of a failed job, as plain text', async () => {
    const log = [
      '2026-01-01T10:00:00.123456Z 00O section_start:1767261600:step_script\r\x1b[0K\x1b[0;mExecuting "step_script"',
      '2026-01-01T10:00:01.123456Z 01O expect(received).toBe(expected)\r',
      '2026-01-01T10:00:02.123456Z 00O+\x1b[31;1mERROR: Job failed: exit code 1',
      '\x1b[0;m',
    ].join('\n');
    const glab = fakeGlab(log);
    const job = { name: 'test', url: 'https://git.acme.dev/acme/web/storm/-/jobs/93' };
    expect(await glabHost().failedLog(PR, job)).toBe(
      'Executing "step_script"\nexpect(received).toBe(expected)\nERROR: Job failed: exit code 1',
    );
    expect(glab.calls()).toEqual([`api --hostname git.acme.dev ${PROJECT}/jobs/93/trace --method GET`]);
    expect(await glabHost().failedLog(PR, { name: 'deploy', url: 'https://ci.example.com/42' })).toBeNull();
    expect(await glabHost().failedLog(PR, { name: 'pipeline', url: null })).toBeNull();
  });

  test('fails with what GitLab says, how to log in, or that glab is missing', async () => {
    fakeGlab('glab: 404 Project Not Found (HTTP 404)', 1);
    await expect(glabHost().close(PR)).rejects.toThrow('404 Project Not Found (HTTP 404)');
    fakeGlab({ data: { project: null } });
    await expect(glabHost().view(PR)).rejects.toThrow('GitLab has no merge request acme/web/storm!7');
    fakeGlab('glab: 401 Unauthorized (HTTP 401)', 1);
    await expect(glabHost().view(PR)).rejects.toThrow('is not logged in to git.acme.dev (glab auth login --hostname');
    fakeGlab('Invalid token', 1);
    await expect(glabHost().view(PR)).rejects.toThrow('is not logged in to git.acme.dev (glab auth login --hostname');
    process.env.STRIPBAY_GLAB = join(tempDir(), 'missing-glab');
    await expect(glabHost().view(PR)).rejects.toThrow('not installed (brew install glab, then glab auth login)');
  });

  test('is played by the glab of the demo: it reads, answers, merges and closes as GitLab does', async () => {
    const [, draft] = Object.entries(DEMO_PRS).find(([, pr]) => pr.threads.length)!;
    const home = tempDir();
    writeFileSync(demoPrsFile(home), JSON.stringify({ [PR.url.replace('git.acme.dev', 'gitlab.acme.dev')]: draft }));
    const previousHome = process.env.STRIPBAY_HOME;
    Object.assign(process.env, { STRIPBAY_HOME: home, STRIPBAY_GLAB: DEMO_GLAB });
    try {
      const pr = { ...PR, url: PR.url.replace('git.acme.dev', 'gitlab.acme.dev'), host: 'gitlab.acme.dev' };
      const { title, state, checks, mergeable, head, threads } = draft;
      expect(await glabHost().view(pr)).toMatchObject({ title, state, checks, mergeable, head, threads });
      expect(await glabHost().brief(pr)).toMatchObject({ title, state, checks });
      await glabHost().reply(pr, threads[0]!.id, 'Done.');
      await glabHost().resolve(pr, threads[0]!.id);
      const [answered] = (await glabHost().view(pr)).threads;
      expect(answered).toMatchObject({ resolved: true });
      expect(answered?.comments.at(-1)?.body).toBe('Done.');
      await expect(glabHost().merge(pr, draft)).rejects.toThrow('draft status: 405 Method Not Allowed');
      await glabHost().close(pr);
      expect((await glabHost().view(pr)).state).toBe('closed');
    } finally {
      if (previousHome === undefined) delete process.env.STRIPBAY_HOME;
      else process.env.STRIPBAY_HOME = previousHome;
    }
  });

  test('knows the hosts it has a token for', async () => {
    const glab = fakeGlab('a-token\n');
    expect(await glabKnows('git.acme.dev')).toBe(true);
    expect(glab.calls()).toEqual(['config get token --host git.acme.dev']);
    fakeGlab('\n');
    expect(await glabKnows('bitbucket.org')).toBe(false);
    process.env.STRIPBAY_GLAB = join(tempDir(), 'missing-glab');
    expect(await glabKnows('git.acme.dev')).toBe(false);
  });
});

const MAY_NOT_MERGE = `#!/bin/sh
case "$*" in
  *"/merge --method PUT"*) echo "glab: 401 Unauthorized (HTTP 401)" >&2; exit 1 ;;
  *) echo '{"detailed_merge_status":"mergeable"}' ;;
esac
`;
