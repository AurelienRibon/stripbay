import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { updateApp } from '../src/core/apps';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso, writeTx, type Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { REST_MS } from '../src/core/launched';
import { localMergesToTidy, recordLocalDelivery } from '../src/core/local-merges';
import { checkOwnerActions } from '../src/core/owner-actions';
import { hasPendingMerge } from '../src/core/prs';
import { createTicket, getTicketDetail, listTickets, setStatus } from '../src/core/tickets';
import type { ChangeHub } from '../src/server/changes';
import { startLocalMerges, tidyLocalMerges, type LocalMerges } from '../src/server/local-merges';
import { agent, NO_LIVE, testStore } from './helpers';
import { commitAsync, gitAsync, repos } from './repos';

const AGENT = agent('s1');
const BRANCH = 'storm-1-chart';
const NO_ROUND = 3_600_000; // the rounds the tests make happen themselves

interface Workshop {
  store: Store;
  checkout: string; // the main checkout, on main, of a repository with no GitHub
  worktree: string; // the ticket's, on its branch with a commit of its own
  id: string; // the ticket, handed over for review
  blocked: string[][]; // the tickets each new blocker was about
  merges: LocalMerges;
}

// A repository without GitHub, with the worktree of a ticket on a branch with work, handed over as `stripbay done`
// does there.
async function workshop(files: Record<string, string> = { 'chart.ts': 'points' }): Promise<Workshop> {
  const checkout = realpathSync(repos().checkout);
  const worktree = join(checkout, '.claude/worktrees', BRANCH);
  await gitAsync(checkout, 'worktree', 'add', '--quiet', '-b', BRANCH, worktree);
  await commitAsync(worktree, files);

  const store = testStore();
  updateApp(store, 'storm', { paths: [checkout] });
  const { id } = createTicket(store, { app: 'storm', title: 'Chart' }, USER);
  claimTicket(store, id, AGENT, NO_LIVE);
  const delivery = { root: checkout, branch: BRANCH, base: 'main', subject: `Chart (${id})`, body: '' };
  writeTx(store, () => recordLocalDelivery(store, id, delivery, nowIso()));
  addEntry(store, id, { kind: 'summary', title: 'Done' }, AGENT);
  const blocked: string[][] = [];
  const hub: ChangeHub = { subscribe: () => () => true, notify: () => {}, stop: () => {} };
  const merges = startLocalMerges(store, () => NO_LIVE, hub, { onBlocked: (ids) => blocked.push(ids) }, NO_ROUND);
  return { store, checkout, worktree, id, blocked, merges };
}

function titles(store: Store, id: string): string[] {
  return getTicketDetail(store, id, NO_LIVE).events.map((event) => event.title);
}

function rest(store: Store): void {
  store.db.query('UPDATE events SET created_at = ?').run(new Date(Date.now() - 2 * REST_MS).toISOString());
}

describe.concurrent('merging a branch where there is no GitHub', () => {
  test('waits for the approval, then squashes the branch into main and tells the agent', async () => {
    const { store, checkout, id, merges } = await workshop();
    await merges.mergeTicket(id);
    expect(await gitAsync(checkout, 'log', '--format=%s', '-1', 'main')).not.toBe(`Chart (${id})`);

    setStatus(store, id, 'done', USER);
    expect(hasPendingMerge(store, id)).toBe(true);
    await merges.mergeTicket(id);
    merges.stop();
    const main = await gitAsync(checkout, 'rev-parse', 'main');
    expect(await gitAsync(checkout, 'log', '--format=%s', '-1', 'main')).toBe(`Chart (${id})`);
    expect(readFileSync(join(checkout, 'chart.ts'), 'utf8')).toBe('points');
    expect(titles(store, id).at(-1)).toBe(`Branch ${BRANCH} merged into main as ${main.slice(0, 7)}`);
    expect(getTicketDetail(store, id, NO_LIVE).localMerge).toMatchObject({ mergeCommit: main, blocker: null });
    expect(hasPendingMerge(store, id)).toBe(false);
    expect(checkOwnerActions(store, [id], null, 's1').actions.map((action) => action.kind)).toEqual(['merged']);
  });

  test('journals a conflict once, wakes the agent, and merges once it is resolved on the branch', async () => {
    const { store, checkout, worktree, id, blocked, merges } = await workshop({ 'README.md': 'from the branch' });
    await commitAsync(checkout, { 'README.md': 'from main' });
    setStatus(store, id, 'done', USER);
    await merges.mergeTicket(id);
    await merges.mergeTicket(id);
    const notMerged = `Branch ${BRANCH} not merged into main: conflict`;
    expect(titles(store, id).filter((title) => title === notMerged)).toHaveLength(1);
    expect(blocked).toEqual([[id]]);
    expect(listTickets(store, { mergeBlocked: true }, NO_LIVE).map((ticket) => ticket.id)).toEqual([id]);
    expect(checkOwnerActions(store, [id], null, 's1').actions.map((action) => action.kind)).toEqual(['merge blocked']);

    await gitAsync(worktree, 'merge', '--quiet', '-X', 'ours', 'main');
    await merges.mergeTicket(id);
    merges.stop();
    expect(readFileSync(join(checkout, 'README.md'), 'utf8')).toBe('from the branch');
    expect(titles(store, id).at(-1)).toStartWith(`Branch ${BRANCH} merged into main as `);
  });

  test('leaves an approval withdrawn, and a dropped ticket, unmerged', async () => {
    const { store, checkout, id, merges } = await workshop();
    const main = await gitAsync(checkout, 'rev-parse', 'main');
    setStatus(store, id, 'done', USER);
    setStatus(store, id, 'doing', USER);
    await merges.mergeTicket(id);
    setStatus(store, id, 'done', USER);
    setStatus(store, id, 'dropped', USER);
    await merges.mergeTicket(id);
    merges.stop();
    expect(await gitAsync(checkout, 'rev-parse', 'main')).toBe(main);
  });

  test('tidies up the worktree and the branch once the work is at rest', async () => {
    const { store, checkout, worktree, id, merges } = await workshop();
    setStatus(store, id, 'done', USER);
    await merges.mergeTicket(id);
    merges.stop();
    expect(localMergesToTidy(store, NO_LIVE)).toEqual([]); // just merged: the agent may still stop its preview

    rest(store);
    const stopped: string[] = [];
    expect(await tidyLocalMerges(store, NO_LIVE, async (folder) => stopped.push(folder))).toBe(true);
    expect(stopped).toEqual([worktree]);
    expect(existsSync(worktree)).toBe(false);
    expect(await gitAsync(checkout, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/')).toBe('main');
    expect(titles(store, id).at(-1)).toBe(
      `Tidied up after the merge of ${BRANCH}: removed the worktree ${worktree}, the branch ${BRANCH}`,
    );
    rest(store);
    expect(localMergesToTidy(store, NO_LIVE)).toEqual([]);
  });
});
