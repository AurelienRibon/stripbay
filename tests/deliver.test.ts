import { describe, expect, test } from 'bun:test';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createApp } from '../src/core/apps';
import { USER } from '../src/core/context';
import { openStore, type Store } from '../src/core/db';
import type { PrSnapshot } from '../src/core/prs';
import { createTicket, getTicketDetail, setStatus } from '../src/core/tickets';
import type { Ticket, TicketDetail } from '../src/core/types';
import { parseRemoteUrl } from '../src/git/target';
import { demoPrsFile } from '../scripts/demo/prs';
import { agent, NO_LIVE, runCli, tempDir, type CliResult } from './helpers';
import { commitAsync, gitAsync, onHost, repos } from './repos';

const DEMO_GH = join(import.meta.dir, '../scripts/demo/gh.ts');
const DEMO_GLAB = join(import.meta.dir, '../scripts/demo/glab.ts');
const GITHUB = 'https://github.com/acme/storm';
const GITLAB = 'https://gitlab.acme.dev/acme/web/storm';
const MESSAGE = 'Keep the chart points between tabs\n\nThe points were dropped on `tabChange`.';

interface Workshop {
  home: string;
  store: Store;
  checkout: string;
  origin: string;
}

// A checkout whose origin reads as a repository on GitHub, or on another host, and is a local one, and a Stripbay home
// with its app, whose gh and glab are the demo ones: nothing leaves the machine. With no host, origin is what it is: a
// folder.
async function workshop({ url = GITHUB }: { url?: string | null } = {}): Promise<Workshop> {
  const checkout = realpathSync(repos().checkout);
  const origin = join(dirname(checkout), 'origin.git');
  if (url) await onHost(checkout, url);
  const home = tempDir();
  writeFileSync(demoPrsFile(home), '{}');
  const store = openStore(home);
  createApp(store, { key: 'storm', name: 'STORM', prefix: 'STORM', paths: [checkout] });
  return { home, store, checkout, origin };
}

async function done(home: string, cwd: string, id: string, ...options: string[]): Promise<CliResult> {
  const env = { STRIPBAY_GH: DEMO_GH, STRIPBAY_GLAB: DEMO_GLAB };
  return runCli(home, ['done', id, 'Fixed', ...options], { cwd, sessionId: 's1', env });
}

// The same with no gh nor glab at all: a call to them fails.
async function doneWithoutGh(home: string, cwd: string, id: string, ...options: string[]): Promise<CliResult> {
  const env = { STRIPBAY_GH: join(home, 'no-gh') };
  return runCli(home, ['done', id, 'Fixed', ...options], { cwd, sessionId: 's1', env });
}

function ticket(store: Store, title: string): Ticket {
  return createTicket(store, { app: 'storm', title }, USER);
}

function show(store: Store, id: string): TicketDetail {
  return getTicketDetail(store, id, NO_LIVE);
}

function commitOf(store: Store, id: string): { root: string; subject: string; body: string } | null {
  return store.db
    .query<{ root: string; subject: string; body: string }, [string]>(
      'SELECT root, subject, body FROM local_merges WHERE ticket_id = ?',
    )
    .get(id);
}

function demoPrs(home: string): Record<string, PrSnapshot> {
  return JSON.parse(readFileSync(demoPrsFile(home), 'utf8'));
}

describe.concurrent('stripbay done', () => {
  test('pushes the branch and opens its pull request, then pushes to it and links it to the next ticket', async () => {
    const { home, store, checkout, origin } = await workshop();
    const [first, second] = [ticket(store, 'Chart'), ticket(store, 'Legend')];
    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'storm-1-chart');
    await commitAsync(checkout, { 'chart.ts': 'points' });

    const untold = await done(home, checkout, first.id);
    expect(untold.stderr).toContain('The branch storm-1-chart has no pull request yet: give its title and description');
    expect(show(store, first.id).status).toBe('todo');
    expect(await gitAsync(origin, 'branch', '--list', 'storm-1-chart')).toBe('');

    writeFileSync(join(checkout, 'scratch.txt'), 'notes');
    const dirty = await done(home, checkout, first.id, '--pr', MESSAGE);
    expect(dirty.stderr).toContain(`Uncommitted changes in ${checkout}: scratch.txt. Commit them`);
    const head = await commitAsync(checkout, { 'scratch.txt': 'notes' });

    const opened = await done(home, checkout, first.id, '--pr', MESSAGE);
    expect(opened.stderr).toBe('');
    expect(opened.stdout.split('\n')[1]).toBe(`PR #1 opened: ${GITHUB}/pull/1`);
    expect(await gitAsync(origin, 'rev-parse', 'storm-1-chart')).toBe(head);
    expect(demoPrs(home)[`${GITHUB}/pull/1`]).toMatchObject({
      title: 'Keep the chart points between tabs',
      headBranch: 'storm-1-chart',
      state: 'open',
    });
    expect(show(store, first.id)).toMatchObject({ status: 'review', prs: [{ url: `${GITHUB}/pull/1` }] });

    const next = await commitAsync(checkout, { 'legend.ts': 'labels' });
    const pushed = await done(home, checkout, second.id);
    expect(pushed.stdout.split('\n')[1]).toBe(`Pushed to PR #1: ${GITHUB}/pull/1`);
    expect(await gitAsync(origin, 'rev-parse', 'storm-1-chart')).toBe(next);
    expect(show(store, second.id).prs.map((pr) => pr.links.map((link) => link.ticketId))).toEqual([
      [first.id, second.id],
    ]);

    const renamed = await done(home, checkout, second.id, '--pr', 'Keep the chart points and the legend');
    expect(renamed.stdout.split('\n')[1]).toBe(`Pushed to PR #1, title and description updated: ${GITHUB}/pull/1`);
    expect(demoPrs(home)[`${GITHUB}/pull/1`]?.title).toBe('Keep the chart points and the legend');
  }, 60_000);

  test('hands over again without a pull request from a branch already merged: the ticket went on without code', async () => {
    const { home, store, checkout } = await workshop();
    const { id } = ticket(store, 'Chart');
    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'storm-1-chart');
    const head = await commitAsync(checkout, { 'chart.ts': 'points' });
    await done(home, checkout, id, '--pr', MESSAGE);
    setStatus(store, id, 'done', USER);
    store.db.run("UPDATE pull_requests SET state = 'merged', head = ?", [head]);

    setStatus(store, id, 'doing', agent('s1'));
    const deployed = await done(home, checkout, id);
    expect(deployed.stderr).toBe('');
    expect(deployed.stdout.split('\n')[1]).toBe('No pull request: the branch storm-1-chart is merged already.');
    expect(show(store, id).status).toBe('review');
  }, 60_000);

  test('without GitHub, leaves the branch here for Stripbay to merge once approved, --pr naming its commit', async () => {
    const { home, store, checkout, origin } = await workshop({ url: null });
    const [first, second] = [ticket(store, 'Chart'), ticket(store, 'Legend')];
    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'storm-1-chart');
    await commitAsync(checkout, { 'chart.ts': 'points' });

    const named = await doneWithoutGh(home, checkout, first.id, '--pr', MESSAGE);
    expect(named.stderr).toBe('');
    expect(named.stdout.split('\n')[1]).toBe(
      'No GitHub or GitLab, no pull request: Stripbay merges storm-1-chart into main once the owner approves.',
    );
    expect(await gitAsync(origin, 'branch', '--list', 'storm-1-chart')).toBe('');
    expect(show(store, first.id)).toMatchObject({
      status: 'review',
      prs: [],
      localMerge: { branch: 'storm-1-chart', base: 'main', approved: false, mergedAt: null },
    });
    expect(commitOf(store, first.id)).toEqual({
      root: checkout,
      subject: 'Keep the chart points between tabs (STORM-1)',
      body: 'The points were dropped on `tabChange`.',
    });

    await gitAsync(checkout, 'remote', 'set-url', 'origin', 'git@gitlab.com:acme/storm.git');
    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'storm-2-legend', 'main');
    await commitAsync(checkout, { 'legend.ts': 'labels' });
    const untitled = await doneWithoutGh(home, checkout, second.id);
    expect(untitled.stderr).toBe('');
    expect(show(store, second.id).localMerge?.branch).toBe('storm-2-legend');
    expect(commitOf(store, second.id)?.subject).toBe('Legend (STORM-2)');
  }, 60_000);

  test('on GitHub without gh, pushes nothing and says to ask the owner', async () => {
    const { home, store, checkout, origin } = await workshop();
    const { id } = ticket(store, 'Chart');
    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'storm-1-chart');
    await commitAsync(checkout, { 'chart.ts': 'points' });

    const refused = await doneWithoutGh(home, checkout, id, '--pr', MESSAGE);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('The GitHub CLI (gh) is not installed (brew install gh, then gh auth login)');
    expect(refused.stderr).toContain('ask with stripbay blocked');
    expect(await gitAsync(origin, 'branch', '--list', 'storm-1-chart')).toBe('');
    expect(show(store, id)).toMatchObject({ status: 'todo', prs: [], localMerge: null });
  }, 60_000);

  test('on a GitLab glab is logged in to, opens a merge request, then pushes to it', async () => {
    const { home, store, checkout, origin } = await workshop({ url: GITLAB });
    const { id } = ticket(store, 'Chart');
    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'storm-1-chart');
    const head = await commitAsync(checkout, { 'chart.ts': 'points' });

    const opened = await done(home, checkout, id, '--pr', MESSAGE);
    expect(opened.stderr).toBe('');
    expect(opened.stdout.split('\n')[1]).toBe(`PR #1 opened: ${GITLAB}/-/merge_requests/1`);
    expect(await gitAsync(origin, 'rev-parse', 'storm-1-chart')).toBe(head);
    expect(show(store, id)).toMatchObject({
      status: 'review',
      prs: [{ url: `${GITLAB}/-/merge_requests/1`, number: 1 }],
    });

    await commitAsync(checkout, { 'legend.ts': 'labels' });
    const renamed = await done(home, checkout, id, '--pr', 'Keep the chart points and the legend');
    expect(renamed.stdout.split('\n')[1]).toBe(
      `Pushed to PR #1, title and description updated: ${GITLAB}/-/merge_requests/1`,
    );
    expect(demoPrs(home)[`${GITLAB}/-/merge_requests/1`]?.title).toBe('Keep the chart points and the legend');
  }, 60_000);

  test('once glab is logged in, the pull request takes over from the merge on this machine', async () => {
    const { home, store, checkout } = await workshop({ url: GITLAB });
    const { id } = ticket(store, 'Chart');
    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'storm-1-chart');
    await commitAsync(checkout, { 'chart.ts': 'points' });

    await doneWithoutGh(home, checkout, id, '--pr', MESSAGE);
    expect(show(store, id)).toMatchObject({ prs: [], localMerge: { branch: 'storm-1-chart' } });

    await done(home, checkout, id, '--pr', MESSAGE);
    expect(show(store, id)).toMatchObject({ prs: [{ number: 1 }], localMerge: null });
  }, 60_000);

  test('hands a ticket over without a pull request when there is no branch of work, and says why', async () => {
    const { home, store, checkout } = await workshop();
    const { id } = ticket(store, 'Thinking');

    const told = await done(home, checkout, id, '--pr', MESSAGE);
    expect(told.stderr).toBe(
      'stripbay: --pr has no pull request to open: the checkout is on the default branch main\n',
    );
    const url = await done(home, checkout, id, '--pr', `${GITHUB}/pull/7`);
    expect(url.stderr).toContain('--pr takes the title and description of the pull request, stripbay done opens it');

    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'storm-1-thinking');
    const empty = await done(home, checkout, id);
    expect(empty.stdout.split('\n')[1]).toBe('No pull request: the branch storm-1-thinking has no commit of its own.');
    expect(show(store, id)).toMatchObject({ status: 'review', prs: [] });
    const outside = await done(home, home, id);
    expect(outside.stdout.split('\n')[1]).toBe('No pull request: this folder is in no git repository.');
  }, 60_000);
});

describe('the origin of a repository', () => {
  test('is read as a host and a repository, however git reaches it', () => {
    const storm = { host: 'github.com', repo: 'acme/storm' };
    expect(parseRemoteUrl('https://github.com/acme/storm.git')).toEqual(storm);
    expect(parseRemoteUrl('https://github.com/Acme/Storm')).toEqual(storm);
    expect(parseRemoteUrl('git@github.com:acme/storm.git')).toEqual(storm);
    expect(parseRemoteUrl('ssh://git@github.com/acme/storm.git')).toEqual(storm);
    const nested = { host: 'git.acme.dev', repo: 'acme/web/storm' };
    expect(parseRemoteUrl('git@git.acme.dev:Acme/web/storm.git')).toEqual(nested);
    expect(parseRemoteUrl('ssh://git@git.acme.dev:2222/acme/web/storm.git')).toEqual(nested);
    expect(parseRemoteUrl('https://git.acme.dev:8443/acme/web/storm')).toEqual({
      ...nested,
      host: 'git.acme.dev:8443',
    });
    expect(parseRemoteUrl('git@gitlab:acme/web/storm.git')).toEqual({ ...nested, host: 'gitlab' });
    expect(parseRemoteUrl('http://localhost:8080/acme/web/storm.git')).toEqual({ ...nested, host: 'localhost:8080' });
    expect(parseRemoteUrl('/tmp/repos/origin.git')).toBeNull();
    expect(parseRemoteUrl('file:///tmp/repos/origin.git')).toBeNull();
    expect(parseRemoteUrl('')).toBeNull();
  });
});
