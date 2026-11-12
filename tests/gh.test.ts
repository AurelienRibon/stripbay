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
  reviewDecision: '',
  statusCheckRollup: [],
  headRefOid: 'abc123',
};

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
    const dir = fakeGh({ ...VIEW, reviewDecision: 'APPROVED' });
    expect(await ghHost().view(PR)).toEqual({
      title: 'Fix the chart',
      state: 'open',
      checks: 'none',
      review: 'approved',
      mergeable: 'mergeable',
      head: 'abc123',
    });
    expect(readFileSync(join(dir, 'args'), 'utf8')).toStartWith('pr view 7 --repo github.com/acme/stoic --json ');
  });

  test.each([
    [
      'a draft with a conflict',
      { isDraft: true, mergeable: 'CONFLICTING' },
      { state: 'draft', mergeable: 'conflicting' },
    ],
    ['a merged one', { state: 'MERGED', mergeable: 'UNKNOWN' }, { state: 'merged', mergeable: 'unknown' }],
    ['a closed one', { state: 'CLOSED', reviewDecision: null }, { state: 'closed', review: 'none' }],
    ['changes requested', { reviewDecision: 'CHANGES_REQUESTED' }, { review: 'changes_requested' }],
  ])('reads %s', async (_name, view, expected) => {
    fakeGh({ ...VIEW, ...view });
    expect(await ghHost().view(PR)).toMatchObject(expected);
  });

  test.each<[PrChecks, object[]]>([
    ['passing', [run('SUCCESS'), run('SKIPPED'), run('NEUTRAL'), { state: 'SUCCESS' }]],
    ['pending', [run('SUCCESS'), { status: 'IN_PROGRESS', conclusion: '' }]],
    ['pending', [{ state: 'PENDING' }]],
    ['failing', [run('SUCCESS'), run('FAILURE'), { status: 'QUEUED', conclusion: '' }]],
    ['failing', [run('CANCELLED')]],
    ['failing', [{ state: 'ERROR' }]],
  ])('rolls the checks up as %s', async (expected, statusCheckRollup) => {
    fakeGh({ ...VIEW, statusCheckRollup });
    expect((await ghHost().view(PR)).checks).toBe(expected);
  });

  test('squashes under the title of the pull request, at the commit it read, away from any checkout', async () => {
    const dir = fakeGh('');
    await ghHost().merge(PR, { ...OPEN_PR, title: 'Fix the chart', head: 'abc123' });
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe(
      'pr merge 7 --repo github.com/acme/stoic --squash --subject Fix the chart (#7) --delete-branch --match-head-commit abc123\n',
    );
    expect(readFileSync(join(dir, 'cwd'), 'utf8').trim()).not.toBe(process.cwd());
  });

  test('fails with what gh says, or that gh is missing', async () => {
    fakeGh('GraphQL: Could not resolve to a PullRequest with the number of 7.', 1);
    expect(ghHost().view(PR)).rejects.toThrow('Could not resolve to a PullRequest');
    process.env.DOCKET_GH = join(tempDir(), 'missing-gh');
    expect(ghHost().view(PR)).rejects.toThrow();
  });
});

function run(conclusion: string): { status: string; conclusion: string } {
  return { status: 'COMPLETED', conclusion };
}
