import { describe, expect, test } from 'bun:test';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { openStore } from '../src/core/db';
import type { PrSnapshot } from '../src/core/prs';
import type { TicketDetail } from '../src/core/types';
import { parseRemoteUrl } from '../src/git/branch';
import { demoPrsFile } from '../scripts/demo/prs';
import { runCli, tempDir, type CliResult } from './helpers';
import { commit, git, repos } from './repos';

const DEMO_GH = join(import.meta.dir, '../scripts/demo/gh.ts');
const GITHUB = 'https://github.com/acme/stoic';
const MESSAGE = 'Keep the chart points between tabs\n\nThe points were dropped on `tabChange`.';

// A checkout whose origin reads as a GitHub repository and is a local one, and a Docket home whose gh is the
// demo one: nothing leaves the machine.
function workshop(): { home: string; checkout: string; origin: string } {
  const checkout = realpathSync(repos().checkout);
  const origin = join(dirname(checkout), 'origin.git');
  git(checkout, 'config', `url.${origin}.insteadOf`, `${GITHUB}.git`);
  git(checkout, 'remote', 'set-url', 'origin', `${GITHUB}.git`);
  const home = tempDir();
  writeFileSync(demoPrsFile(home), '{}');
  return { home, checkout, origin };
}

async function done(home: string, cwd: string, id: string, ...options: string[]): Promise<CliResult> {
  return runCli(home, ['review', id, 'Fixed', ...options], { cwd, sessionId: 's1', env: { DOCKET_GH: DEMO_GH } });
}

async function ticket(home: string, title: string): Promise<TicketDetail> {
  const id = (await runCli(home, ['add', 'stoic', title])).stdout.split(' ')[1] ?? '';
  return show(home, id);
}

async function show(home: string, id: string): Promise<TicketDetail> {
  return JSON.parse((await runCli(home, ['show', id, '--json'])).stdout);
}

function demoPrs(home: string): Record<string, PrSnapshot> {
  return JSON.parse(readFileSync(demoPrsFile(home), 'utf8'));
}

describe('docket review', () => {
  test('pushes the branch and opens its pull request, then pushes to it and links it to the next ticket', async () => {
    const { home, checkout, origin } = workshop();
    await runCli(home, ['app', 'add', 'stoic', '--name', 'STOIC', '--prefix', 'STOIC', '--path', checkout]);
    const [first, second] = [await ticket(home, 'Chart'), await ticket(home, 'Legend')];
    git(checkout, 'checkout', '--quiet', '-b', 'stoic-1-chart');
    commit(checkout, { 'chart.ts': 'points' });

    const untold = await done(home, checkout, first.id);
    expect(untold.stderr).toContain('The branch stoic-1-chart has no pull request yet: give its title and description');
    expect((await show(home, first.id)).status).toBe('todo');
    expect(git(origin, 'branch', '--list', 'stoic-1-chart')).toBe('');

    writeFileSync(join(checkout, 'scratch.txt'), 'notes');
    const dirty = await done(home, checkout, first.id, '--pr', MESSAGE);
    expect(dirty.stderr).toContain(`Uncommitted changes in ${checkout}: scratch.txt. Commit them`);
    const head = commit(checkout, { 'scratch.txt': 'notes' });

    const opened = await done(home, checkout, first.id, '--pr', MESSAGE);
    expect(opened.stderr).toBe('');
    expect(opened.stdout.split('\n')[1]).toBe(`PR #1 opened: ${GITHUB}/pull/1`);
    expect(git(origin, 'rev-parse', 'stoic-1-chart')).toBe(head);
    expect(demoPrs(home)[`${GITHUB}/pull/1`]).toMatchObject({
      title: 'Keep the chart points between tabs',
      headBranch: 'stoic-1-chart',
      state: 'open',
    });
    expect(await show(home, first.id)).toMatchObject({ status: 'review', prs: [{ url: `${GITHUB}/pull/1` }] });

    const next = commit(checkout, { 'legend.ts': 'labels' });
    const pushed = await done(home, checkout, second.id);
    expect(pushed.stdout.split('\n')[1]).toBe(`Pushed to PR #1: ${GITHUB}/pull/1`);
    expect(git(origin, 'rev-parse', 'stoic-1-chart')).toBe(next);
    expect((await show(home, second.id)).prs.map((pr) => pr.links.map((link) => link.ticketId))).toEqual([
      [first.id, second.id],
    ]);

    const renamed = await done(home, checkout, second.id, '--pr', 'Keep the chart points and the legend');
    expect(renamed.stdout.split('\n')[1]).toBe(`Pushed to PR #1, title and description updated: ${GITHUB}/pull/1`);
    expect(demoPrs(home)[`${GITHUB}/pull/1`]?.title).toBe('Keep the chart points and the legend');
  }, 60_000);

  test('hands over again without a pull request from a branch already merged: the ticket went on without code', async () => {
    const { home, checkout } = workshop();
    await runCli(home, ['app', 'add', 'stoic', '--name', 'STOIC', '--prefix', 'STOIC', '--path', checkout]);
    const { id } = await ticket(home, 'Chart');
    git(checkout, 'checkout', '--quiet', '-b', 'stoic-1-chart');
    const head = commit(checkout, { 'chart.ts': 'points' });
    await done(home, checkout, id, '--pr', MESSAGE);
    await runCli(home, ['status', id, 'done']);
    const store = openStore(home);
    store.db.run("UPDATE pull_requests SET state = 'merged', head = ?", [head]);
    store.db.close();

    await runCli(home, ['status', id, 'doing'], { sessionId: 's1' });
    const deployed = await done(home, checkout, id);
    expect(deployed.stderr).toBe('');
    expect(deployed.stdout.split('\n')[1]).toBe('No pull request: the branch stoic-1-chart is merged already.');
    expect((await show(home, id)).status).toBe('review');
  }, 60_000);

  test('hands a ticket over without a pull request when there is no branch of work, and says why', async () => {
    const { home, checkout } = workshop();
    await runCli(home, ['app', 'add', 'stoic', '--name', 'STOIC', '--prefix', 'STOIC', '--path', checkout]);
    const { id } = await ticket(home, 'Thinking');

    const told = await done(home, checkout, id, '--pr', MESSAGE);
    expect(told.stderr).toBe('docket: --pr has no pull request to open: the checkout is on the default branch main\n');
    const url = await done(home, checkout, id, '--pr', `${GITHUB}/pull/7`);
    expect(url.stderr).toContain('--pr takes the title and description of the pull request, docket review opens it');

    git(checkout, 'checkout', '--quiet', '-b', 'stoic-1-thinking');
    const empty = await done(home, checkout, id);
    expect(empty.stdout.split('\n')[1]).toBe('No pull request: the branch stoic-1-thinking has no commit of its own.');
    expect(await show(home, id)).toMatchObject({ status: 'review', prs: [] });
    const outside = await done(home, home, id);
    expect(outside.stdout.split('\n')[1]).toBe('No pull request: this folder is in no git repository.');
  }, 60_000);
});

describe('the origin of a repository', () => {
  test('is read as a host and a repository, however git reaches it', () => {
    const stoic = { host: 'github.com', repo: 'acme/stoic' };
    expect(parseRemoteUrl('https://github.com/acme/stoic.git')).toEqual(stoic);
    expect(parseRemoteUrl('https://github.com/Acme/Stoic')).toEqual(stoic);
    expect(parseRemoteUrl('git@github.com:acme/stoic.git')).toEqual(stoic);
    expect(parseRemoteUrl('ssh://git@github.com/acme/stoic.git')).toEqual(stoic);
    expect(parseRemoteUrl('/tmp/repos/origin.git')).toBeNull();
    expect(parseRemoteUrl('')).toBeNull();
  });
});
