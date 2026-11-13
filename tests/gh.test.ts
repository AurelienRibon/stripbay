import { afterEach, describe, expect, test } from 'bun:test';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PrChecks } from '../src/core/types';
import { ghHost } from '../src/github/gh';
import { OPEN_PR, tempDir } from './helpers';

const PR = { url: 'https://github.com/acme/stoic/pull/7', host: 'github.com', repo: 'acme/stoic', number: 7 };
const VIEW = {
  title: 'Fix the chart',
  state: 'OPEN',
  isDraft: false,
  mergeable: 'MERGEABLE',
  reviewDecision: null,
  headRefOid: 'abc123',
  comments: { nodes: [] },
  reviews: { nodes: [] },
};

// What GitHub answers to the read: the pull request, with the checks of its last commit.
function reply(view: object = {}, checks: object[] = []): object {
  const commits = { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: checks } } } }] };
  return { data: { repository: { pullRequest: { ...VIEW, ...view, commits } } } };
}

const previous = process.env.DOCKET_GH;
afterEach(() => {
  if (previous === undefined) delete process.env.DOCKET_GH;
  else process.env.DOCKET_GH = previous;
});

// A gh that logs its arguments and its working directory, prints the given output and exits with the code.
function fakeGh(output: object | string, code = 0): string {
  const dir = tempDir();
  const text = typeof output === 'string' ? output : JSON.stringify(output);
  writeFileSync(join(dir, 'output'), text);
  const stream = code === 0 ? '' : ' >&2';
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/sh\necho "$@" >> "${dir}/args"\npwd -P >> "${dir}/cwd"\ncat "${dir}/output"${stream}\nexit ${code}\n`,
  );
  chmodSync(join(dir, 'gh'), 0o755);
  process.env.DOCKET_GH = join(dir, 'gh');
  return dir;
}

describe('gh', () => {
  test('reads a pull request by repository and number', async () => {
    const dir = fakeGh(reply({ reviewDecision: 'APPROVED' }));
    expect(await ghHost().view(PR)).toEqual({
      title: 'Fix the chart',
      state: 'open',
      checks: 'none',
      review: 'approved',
      mergeable: 'mergeable',
      head: 'abc123',
      failedChecks: [],
      feedback: [],
    });
    expect(readFileSync(join(dir, 'args'), 'utf8')).toStartWith(
      'api graphql --hostname github.com -f owner=acme -f name=stoic -F number=7 -f query=query(',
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

  test('names the checks that failed, and reads the reviews and comments that were posted', async () => {
    const review = { id: 'R1', url: `${PR.url}#pullrequestreview-1`, author: { login: 'ada' }, body: 'Split it' };
    const comment = { id: 'C1', url: `${PR.url}#issuecomment-1`, author: null, body: 'Any news?' };
    const checks = [
      { ...run('test', 'FAILURE'), detailsUrl: 'https://ci/test' },
      run('lint', 'SUCCESS'),
      { context: 'deploy', state: 'FAILURE', targetUrl: null },
    ];
    const reviews = [
      { ...review, state: 'CHANGES_REQUESTED', comments: { nodes: [{ body: 'Here' }, { body: 'And here' }] } },
      { ...review, id: 'R2', state: 'PENDING', comments: { nodes: [] } },
      { ...review, id: 'R3', state: 'DISMISSED', comments: { nodes: [] } },
    ];
    fakeGh(reply({ reviews: { nodes: reviews }, comments: { nodes: [comment] } }, checks));
    expect(await ghHost().view(PR)).toMatchObject({
      failedChecks: [
        { name: 'test', url: 'https://ci/test' },
        { name: 'deploy', url: null },
      ],
      feedback: [
        { id: 'R1', author: 'ada', verdict: 'changes_requested', body: 'Split it', inline: ['Here', 'And here'] },
        { id: 'C1', url: `${PR.url}#issuecomment-1`, author: 'ghost', verdict: null, body: 'Any news?', inline: [] },
      ],
    });
  });

  test('squashes under the title of the pull request, at the commit it read, away from any checkout', async () => {
    const dir = fakeGh('');
    await ghHost().merge(PR, { ...OPEN_PR, title: 'Fix the chart', head: 'abc123' });
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe(
      'pr merge 7 --repo github.com/acme/stoic --squash --subject Fix the chart (#7) --delete-branch --match-head-commit abc123\n',
    );
    expect(readFileSync(join(dir, 'cwd'), 'utf8').trim()).not.toBe(process.cwd());
  });

  test('closes without deleting the branch, away from any checkout', async () => {
    const dir = fakeGh('');
    await ghHost().close(PR);
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe('pr close 7 --repo github.com/acme/stoic\n');
    expect(readFileSync(join(dir, 'cwd'), 'utf8').trim()).not.toBe(process.cwd());
  });

  test('fails with what gh says, or that gh is missing', async () => {
    fakeGh('GraphQL: Could not resolve to a PullRequest with the number of 7.', 1);
    expect(ghHost().view(PR)).rejects.toThrow('Could not resolve to a PullRequest');
    process.env.DOCKET_GH = join(tempDir(), 'missing-gh');
    expect(ghHost().view(PR)).rejects.toThrow();
  });
});

function run(name: string, conclusion: string, startedAt?: string): object {
  return { name, status: 'COMPLETED', conclusion, startedAt };
}
