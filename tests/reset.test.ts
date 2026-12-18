import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { artifactPath, thumbnailPath, type Attachment } from '../src/core/artifacts';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso, type Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { finishedSessions, recordLaunchedSession } from '../src/core/launched';
import { isMovable } from '../src/core/move-rules';
import { listOwnerMoves } from '../src/core/owner-moves';
import { linkPr, savePrSnapshot } from '../src/core/prs';
import { resetTicket } from '../src/core/reset';
import { whyNotResettable } from '../src/core/reset-rules';
import { scheduleTicket } from '../src/core/schedule';
import { createTicket, getTicketDetail, setStatus } from '../src/core/tickets';
import type { PrReadState, TicketDetail } from '../src/core/types';
import { agentWorktree, findTicketWork, removeTicketWork } from '../src/git/worktree';
import { agent, liveMap, NO_LIVE, OPEN_PR, testStore } from './helpers';
import { commit, git, repos } from './repos';

const BRANCH = 'storm-1-wrong-app';
const PR = 'https://github.com/acme/storm/pull/7';

describe('resetting a ticket', () => {
  // A ticket written with a screenshot, launched, then found wrong: its agent claimed it and journaled a file.
  function mistake(): { store: Store; id: string; given: string; journaled: string } {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Wrong app' }, USER, [png()]);
    recordLaunchedSession(store, 's1', nowIso());
    claimTicket(store, id, agent('s1', BRANCH), NO_LIVE);
    const entry = addEntry(store, id, { kind: 'progress', title: 'Looking', attachments: [png()] }, agent('s1'));
    addEntry(store, id, { kind: 'comment', title: 'Wrong app, stop' }, USER);
    const created = getTicketDetail(store, id, NO_LIVE).events[0];
    return { store, id, given: fileOf(store, created?.artifacts[0]), journaled: fileOf(store, entry.artifacts[0]) };
  }

  test('keeps nothing but its creation, the screenshots it was written with included', () => {
    const { store, id, given, journaled } = mistake();
    const thumbnails = [given, journaled].map(thumbnailPath);
    for (const thumbnail of thumbnails) {
      mkdirSync(dirname(thumbnail), { recursive: true });
      writeFileSync(thumbnail, 'small');
    }
    const reset = resetTicket(store, id, NO_LIVE, ['the branch storm-1-wrong-app']);
    expect(reset).toMatchObject({ status: 'todo', branch: null, slug: null, sessions: [], prs: [] });
    expect(reset.events.map(({ author, title, body }) => [author, title, body])).toEqual([
      ['user', 'Created', ''],
      ['user', 'Ticket reset', 'Removed the branch storm-1-wrong-app.'],
    ]);
    expect(existsSync(given)).toBe(true);
    expect(existsSync(journaled)).toBe(false);
    expect(thumbnails.map((thumbnail) => existsSync(thumbnail))).toEqual([true, false]);
  });

  test('lets it move, and Stripbay take its sessions out of Claude Code', () => {
    const { store, id } = mistake();
    const reset = resetTicket(store, id, NO_LIVE);
    expect(isMovable(reset)).toBe(true);
    expect(finishedSessions(store, NO_LIVE)).toEqual(['s1']);
  });

  test('forgets its closed pull requests and its schedule, and opens it again', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Scheduled wrong' }, USER);
    const startAt = new Date(Date.now() + 3_600_000).toISOString();
    scheduleTicket(store, id, { startAt, agent: { model: 'claude-opus-5-5', effort: 'high' } }, USER);
    expect(resetTicket(store, id, NO_LIVE)).toMatchObject({ startAt: null, pendingAgent: null });

    setStatus(store, id, 'doing', agent('s1', BRANCH));
    linkWithState(store, id, 'closed');
    setStatus(store, id, 'done', USER);
    const reset = resetTicket(store, id, NO_LIVE);
    expect(reset).toMatchObject({ status: 'todo', closedAt: null, prs: [] });
    expect(store.db.query('SELECT url FROM pull_requests').all()).toEqual([]);
  });

  test('leaves an idea in the backlog', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Some day', type: 'idea' }, USER);
    addEntry(store, id, { kind: 'comment', title: 'Not that' }, USER);
    expect(resetTicket(store, id, NO_LIVE).status).toBe('backlog');
  });

  test('is one of the owner moves of its app', () => {
    const { store, id } = mistake();
    const earlier = new Date(Date.now() - 60_000).toISOString();
    store.db.query("UPDATE events SET created_at = ? WHERE title = 'Created'").run(earlier);
    resetTicket(store, id, NO_LIVE);
    expect(listOwnerMoves(store, 'storm', 10).map(({ kind, ticketId }) => [kind, ticketId])).toEqual([
      ['reset', id],
      ['created', id],
    ]);
  });

  test('is refused for work that reached GitHub or the default branch, or that nobody did', () => {
    const { store, id } = mistake();
    linkWithState(store, id, 'open');
    expect(() => resetTicket(store, id, NO_LIVE)).toThrow(`${id} cannot be reset. Its pull request is open`);
    linkWithState(store, id, 'merged');
    expect(() => resetTicket(store, id, NO_LIVE)).toThrow('Its work is merged');
    expect(getTicketDetail(store, id, NO_LIVE).events.map((event) => event.title)).not.toContain('Ticket reset');

    const fresh = createTicket(store, { app: 'storm', title: 'Untouched' }, USER);
    expect(() => resetTicket(store, fresh.id, NO_LIVE)).toThrow('Nothing happened on it yet');
  });

  test('is refused while an agent runs: in a terminal, the owner stops it there', () => {
    const { store, id } = mistake();
    const inTerminal = liveMap({ sessionId: 's1', name: 'storm - wrong app' });
    expect(() => resetTicket(store, id, inTerminal)).toThrow('An agent works on it in a terminal');
    const inBackground = liveMap({ sessionId: 's1', name: 'storm - wrong app', jobId: 'job-1' });
    expect(whyNotResettable(getTicketDetail(store, id, inBackground))).toBeNull();
    expect(() => resetTicket(store, id, inBackground)).toThrow('"storm - wrong app" is still running: stop it first');
  });

  test('can be done again, but not on a ticket it just reset', () => {
    const { store, id } = mistake();
    const reset: TicketDetail = resetTicket(store, id, NO_LIVE);
    expect(whyNotResettable(reset)).toBe('Nothing happened on it yet.');
    addEntry(store, id, { kind: 'comment', title: 'Again' }, USER);
    expect(resetTicket(store, id, NO_LIVE).events.map((event) => event.title)).toEqual(['Created', 'Ticket reset']);
  });
});

describe('the work of a ticket in its repository', () => {
  test('goes by force, so that its next agent starts afresh', async () => {
    const { checkout } = repos();
    const worktree = (await agentWorktree(checkout, 'storm-1', BRANCH))?.cwd ?? '';
    commit(worktree, { 'wrong.txt': 'committed' });
    writeFileSync(join(worktree, 'draft.txt'), 'uncommitted');
    git(checkout, 'branch', 'storm-1-earlier');
    git(checkout, 'branch', 'storm-12-other');
    const elsewhere = join(checkout, 'elsewhere');
    git(checkout, 'worktree', 'add', '--quiet', '-b', 'storm-1-moved', elsewhere);

    const work = await findTicketWork(checkout, 'storm-1');
    expect(work.worktrees.map((path) => path.split('/').at(-1))).toEqual(['storm-1-wrong-app', 'elsewhere']);
    expect(work.branches.sort()).toEqual(['storm-1-earlier', 'storm-1-moved', BRANCH]);
    const removed = await removeTicketWork(work);
    expect(removed).toHaveLength(5);
    expect(existsSync(worktree) || existsSync(elsewhere)).toBe(false);
    expect(git(checkout, 'branch', '--format=%(refname:short)').split('\n').sort()).toEqual(['main', 'storm-12-other']);

    const next = await agentWorktree(checkout, 'storm-1', 'storm-1-right-app');
    expect(next?.branch).toBe('storm-1-right-app');
    expect(existsSync(join(next?.cwd ?? '', 'wrong.txt'))).toBe(false);
  });

  test('never takes the main checkout, nor the branch it is on', async () => {
    const { checkout } = repos();
    git(checkout, 'checkout', '--quiet', '-b', 'storm-1-in-main');
    mkdirSync(join(checkout, '.claude', 'worktrees'), { recursive: true });
    expect(await findTicketWork(checkout, 'storm-1')).toEqual({ root: checkout, worktrees: [], branches: [] });
  });
});

function linkWithState(store: Store, id: string, state: PrReadState): void {
  const at = nowIso();
  linkPr(store, id, PR, USER, at);
  savePrSnapshot(store, PR, { ...OPEN_PR, state }, at);
}

function fileOf(store: Store, artifact: Parameters<typeof artifactPath>[1] | undefined): string {
  const file = artifact && artifactPath(store.home, artifact);
  if (!file) throw new Error('No file kept');
  return file;
}

function png(): Attachment {
  return { type: 'bytes', name: 'shot.png', data: new Uint8Array([1]), caption: '' };
}
