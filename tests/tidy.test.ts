import { describe, expect, test } from 'bun:test';
import { existsSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { updateApp } from '../src/core/apps';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso, writeTx, type Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { REST_MS } from '../src/core/launched';
import { syncPrs } from '../src/core/pr-sync';
import { linkPr, prsToWatch } from '../src/core/prs';
import { prsToTidy } from '../src/core/tidy';
import { createTicket, getTicketDetail, setStatus } from '../src/core/tickets';
import { processesIn, stopProcessesIn } from '../src/server/processes';
import { tidyOnce } from '../src/server/tidy';
import { agent, fakePrHost, liveMap, NO_LIVE, tempDir, testStore, type FakePrHost } from './helpers';
import { commitAsync, gitAsync, repos } from './repos';

const AGENT = agent('s1');
const GITHUB = 'https://github.com/acme/storm';
const PR = `${GITHUB}/pull/1`;
const BRANCH = 'storm-1-chart';

interface Workshop {
  store: Store;
  host: FakePrHost;
  checkout: string;
  origin: string;
  worktree: string;
  head: string; // the last commit of the branch, pushed
  id: string; // the ticket of the pull request, in review
  stopped: string[]; // the folders tidying up stopped what ran in, in order
}

// A repository whose origin reads as GitHub, with the worktree of a ticket on a pushed branch that has a pull
// request, as an agent leaves them when it hands the ticket over.
async function workshop(): Promise<Workshop> {
  const checkout = realpathSync(repos().checkout);
  const origin = join(dirname(checkout), 'origin.git');
  await gitAsync(checkout, 'config', `url.${origin}.insteadOf`, `${GITHUB}.git`);
  await gitAsync(checkout, 'remote', 'set-url', 'origin', `${GITHUB}.git`);
  const worktree = join(checkout, '.claude/worktrees', BRANCH);
  await gitAsync(checkout, 'worktree', 'add', '--quiet', '-b', BRANCH, worktree);
  const head = await commitAsync(worktree, { 'chart.ts': 'points' });
  await gitAsync(worktree, 'push', '--quiet', 'origin', BRANCH);

  const store = testStore();
  updateApp(store, 'storm', { paths: [checkout] });
  const host = fakePrHost();
  host.set(PR, { head, headBranch: BRANCH });
  const { id } = createTicket(store, { app: 'storm', title: 'Chart' }, USER);
  claimTicket(store, id, AGENT, NO_LIVE);
  writeTx(store, () => linkPr(store, id, PR, AGENT, nowIso()));
  addEntry(store, id, { kind: 'summary', title: 'Done' }, AGENT);
  return { store, host, checkout, origin, worktree, head, id, stopped: [] };
}

// The owner approves, Stripbay merges, and everything on the ticket is long past.
async function mergeAndRest({ store, host, id }: Workshop): Promise<void> {
  setStatus(store, id, 'done', USER);
  await syncPrs(store, host, prsToWatch(store));
  rest(store);
}

function rest(store: Store): void {
  const longAgo = new Date(Date.now() - 2 * REST_MS).toISOString();
  store.db.query('UPDATE events SET created_at = ?').run(longAgo);
}

// Listing what runs in a folder reads every process of the machine: tested on its own, below.
function tidy({ store, host, stopped }: Workshop, live = NO_LIVE): Promise<boolean> {
  return tidyOnce(store, host, live, new Set(), async (folder) => stopped.push(folder));
}

function journaled(store: Store, id: string): string[] {
  const events = getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.title.includes('idied up'));
  return events.map((event) => event.title);
}

async function branches(repo: string): Promise<string[]> {
  return (await gitAsync(repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/')).split('\n');
}

describe.concurrent('tidying up after a pull request', () => {
  test('waits for the ticket to be closed and everything on it to be at rest', async () => {
    const shop = await workshop();
    const { store, host, id } = shop;
    await syncPrs(store, host, prsToWatch(store));
    rest(store);
    expect(prsToTidy(store, NO_LIVE)).toEqual([]);

    setStatus(store, id, 'done', USER);
    await syncPrs(store, host, prsToWatch(store));
    expect(prsToTidy(store, NO_LIVE)).toEqual([]); // just merged: the agent may still be stopping its preview
    rest(store);
    const busy = liveMap({ sessionId: 's1', status: 'busy' });
    expect(prsToTidy(store, busy)).toEqual([]);
    const idle = liveMap({
      sessionId: 's1',
      status: 'idle',
      updatedAt: new Date(Date.now() - 2 * REST_MS).toISOString(),
    });
    expect(prsToTidy(store, idle).map((pr) => pr.url)).toEqual([PR]);
    expect(prsToTidy(store, NO_LIVE)).toMatchObject([
      { url: PR, merged: true, headBranch: BRANCH, ticketIds: [id], folders: [shop.checkout] },
    ]);
  });

  test('removes the worktree, the branch and the branch on origin of a merged one, once', async () => {
    const shop = await workshop();
    await mergeAndRest(shop);
    expect(await tidy(shop)).toBe(true);
    expect(shop.stopped).toEqual([shop.worktree]);
    expect(existsSync(shop.worktree)).toBe(false);
    expect(await branches(shop.checkout)).toEqual(['main']);
    expect(await branches(shop.origin)).toEqual(['main']);
    expect(journaled(shop.store, shop.id)).toEqual([
      `Tidied up after PR #1: removed the worktree ${shop.worktree}, the branch ${BRANCH}, its branch on origin`,
    ]);
    rest(shop.store);
    expect(prsToTidy(shop.store, NO_LIVE)).toEqual([]);
  });

  test('leaves a worktree with uncommitted changes, and says so once', async () => {
    const shop = await workshop();
    writeFileSync(join(shop.worktree, 'notes.txt'), 'not committed');
    await mergeAndRest(shop);
    await tidy(shop);
    expect(existsSync(shop.worktree)).toBe(true);
    expect(await branches(shop.checkout)).toContain(BRANCH);
    expect(journaled(shop.store, shop.id)).toEqual([
      `Not tidied up after PR #1: uncommitted changes in ${shop.worktree}`,
    ]);
    rest(shop.store);
    expect(await tidy(shop)).toBe(false);
  });

  test('leaves a branch with commits that never reached the pull request', async () => {
    const shop = await workshop();
    await commitAsync(shop.worktree, { 'late.ts': 'after the push' });
    await mergeAndRest(shop);
    await tidy(shop);
    expect(existsSync(shop.worktree)).toBe(true);
    expect(journaled(shop.store, shop.id)).toEqual([
      `Not tidied up after PR #1: the branch ${BRANCH} has commits that never reached the pull request`,
    ]);
  });

  test('leaves the branch on origin when a commit landed there since the pull request was read', async () => {
    const shop = await workshop();
    const clone = join(dirname(shop.checkout), 'colleague');
    await gitAsync(dirname(shop.checkout), 'clone', '--quiet', '--branch', BRANCH, shop.origin, clone);
    await commitAsync(clone, { 'late.ts': 'pushed by someone else' });
    await gitAsync(clone, 'push', '--quiet', 'origin', BRANCH);
    await mergeAndRest(shop);
    await tidy(shop);
    expect(await branches(shop.origin)).toContain(BRANCH);
    expect(journaled(shop.store, shop.id)).toEqual([
      `Tidied up after PR #1: removed the worktree ${shop.worktree}, the branch ${BRANCH}`,
    ]);
  });

  test('leaves a worktree another worktree was made inside of, where git ignores it', async () => {
    const shop = await workshop();
    await gitAsync(
      shop.worktree,
      'worktree',
      'add',
      '--quiet',
      '-b',
      'nested',
      join(shop.worktree, 'node_modules/nested'),
    );
    await commitAsync(shop.worktree, { '.gitignore': 'node_modules\n' });
    await gitAsync(shop.worktree, 'push', '--quiet', 'origin', BRANCH);
    shop.host.set(PR, { head: await gitAsync(shop.worktree, 'rev-parse', 'HEAD') });
    await mergeAndRest(shop);
    await tidy(shop);
    expect(existsSync(join(shop.worktree, 'node_modules/nested'))).toBe(true);
    expect(journaled(shop.store, shop.id)).toEqual([
      `Not tidied up after PR #1: another worktree lives inside ${shop.worktree}`,
    ]);
  });

  test('touches nothing of a branch that is not named after a ticket of the pull request', async () => {
    const shop = await workshop();
    await gitAsync(shop.worktree, 'branch', '--quiet', '-m', 'develop');
    await gitAsync(shop.worktree, 'push', '--quiet', 'origin', 'develop');
    shop.host.set(PR, { headBranch: 'develop' });
    await mergeAndRest(shop);
    expect(await tidy(shop)).toBe(true);
    expect(existsSync(shop.worktree)).toBe(true);
    expect(await branches(shop.checkout)).toContain('develop');
    expect(await branches(shop.origin)).toContain('develop');
    expect(journaled(shop.store, shop.id)).toEqual([]);
  });

  test('is not held up by pull requests that wait for a session to leave their worktree', async () => {
    const shop = await workshop();
    await mergeAndRest(shop);
    const sitting = liveMap({ sessionId: 'terminal', cwd: shop.worktree, status: 'idle' });
    for (let n = 2; n <= 8; n++) {
      const url = `${GITHUB}/pull/${n}`;
      shop.host.set(url, { state: 'merged', headBranch: `storm-1-other-${n}` });
      writeTx(shop.store, () => linkPr(shop.store, shop.id, url, AGENT, nowIso()));
    }
    await syncPrs(
      shop.store,
      shop.host,
      [2, 3, 4, 5, 6, 7, 8].map((n) => `${GITHUB}/pull/${n}`),
    );
    shop.store.db.run(`UPDATE pull_requests SET created_at = '2030-01-01' WHERE url != '${PR}'`);
    rest(shop.store);
    expect(prsToTidy(shop.store, NO_LIVE)[0]?.url).toBe(PR);
    await tidy(shop, sitting);
    const left = shop.store.db.query('SELECT url FROM pull_requests WHERE tidied_at IS NULL ORDER BY url').all();
    expect(left).toEqual([{ url: PR }, { url: `${GITHUB}/pull/7` }, { url: `${GITHUB}/pull/8` }]);
  });

  test('waits while a session sits in the worktree, whatever it does', async () => {
    const shop = await workshop();
    await mergeAndRest(shop);
    const sitting = liveMap({ sessionId: 'terminal', cwd: join(shop.worktree, 'src'), status: 'idle' });
    expect(await tidy(shop, sitting)).toBe(false);
    expect(existsSync(shop.worktree)).toBe(true);
    expect(await tidy(shop)).toBe(true);
    expect(existsSync(shop.worktree)).toBe(false);
  });

  test('removes only the worktree of a pull request closed without merging: its branches stay', async () => {
    const shop = await workshop();
    setStatus(shop.store, shop.id, 'dropped', USER);
    shop.host.set(PR, { state: 'closed' });
    await syncPrs(shop.store, shop.host, [PR]);
    rest(shop.store);
    await tidy(shop);
    expect(existsSync(shop.worktree)).toBe(false);
    expect(await branches(shop.checkout)).toContain(BRANCH);
    expect(await branches(shop.origin)).toContain(BRANCH);
    expect(journaled(shop.store, shop.id)).toEqual([`Tidied up after PR #1: removed the worktree ${shop.worktree}`]);
  });

  test('reads GitHub once more for a pull request merged before Stripbay kept its branch, and touches no other repository', async () => {
    const shop = await workshop();
    await mergeAndRest(shop);
    shop.store.db.run('UPDATE pull_requests SET head = NULL, head_branch = NULL');
    await gitAsync(shop.checkout, 'remote', 'set-url', 'origin', 'https://github.com/acme/other.git');
    expect(await tidy(shop)).toBe(true);
    expect(existsSync(shop.worktree)).toBe(true);
    expect(journaled(shop.store, shop.id)).toEqual([]);
    expect(shop.store.db.query('SELECT head_branch FROM pull_requests').get()).toEqual({ head_branch: BRANCH });
  });
});

describe.concurrent('what runs in a folder', () => {
  test('is found by its working directory and stopped', async () => {
    const folder = realpathSync(tempDir());
    const child = Bun.spawn(['sleep', '30'], { cwd: folder });
    const elsewhere = Bun.spawn(['sleep', '30'], { cwd: realpathSync(tempDir()) });
    try {
      expect(await processesIn(folder)).toEqual([child.pid]);
      expect(await stopProcessesIn(folder)).toEqual([child.pid]);
      await child.exited;
      expect(await processesIn(folder)).toEqual([]);
      expect(elsewhere.killed).toBe(false);
    } finally {
      child.kill();
      elsewhere.kill();
    }
  });
});
