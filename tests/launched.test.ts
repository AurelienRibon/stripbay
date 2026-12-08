import { describe, expect, test } from 'bun:test';
import { updateApp } from '../src/core/apps';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso, writeTx, type Store } from '../src/core/db';
import { launchAgent } from '../src/core/launch';
import { listJournal } from '../src/core/stripbay-journal';
import { finishedSessions, removeFinishedSessions, REST_MS } from '../src/core/launched';
import { startListening } from '../src/core/listeners';
import { linkPr, markMerged } from '../src/core/prs';
import { createTicket, deleteTicket, setStatus } from '../src/core/tickets';
import { AFTERWORD_MS } from '../src/cli/listen';
import { CLEANUP_EVERY_MS } from '../src/server/cleanup';
import { agent, fakeLauncher, liveMap, NO_LIVE, tempDir, testStore, type FakeLauncher } from './helpers';

const PR = 'https://github.com/acme/storm/pull/1';
const MINUTE = 60_000;

// A ticket with the agent Stripbay launched on it, the session s1.
async function launched(): Promise<{ store: Store; launcher: FakeLauncher; id: string }> {
  const store = testStore();
  updateApp(store, 'storm', { paths: [tempDir()] });
  const launcher = fakeLauncher();
  const { id } = createTicket(store, { app: 'storm', title: 'Fix the chart' }, USER);
  await launchAgent(store, launcher, id, { model: 'claude-opus-5-5', effort: 'high' }, () => NO_LIVE);
  return { store, launcher, id };
}

function inAWhile(minutes = 11): number {
  return Date.now() + minutes * MINUTE;
}

function idleSince(time: number) {
  return liveMap({ sessionId: 's1', status: 'idle', updatedAt: new Date(time).toISOString() });
}

describe('a session Stripbay launched', () => {
  test('is finished once its ticket is closed and nothing happened on it for a while', async () => {
    const { store, id } = await launched();
    expect(finishedSessions(store, NO_LIVE, inAWhile())).toEqual([]);
    setStatus(store, id, 'review', agent('s1'));
    setStatus(store, id, 'done', USER);
    expect(finishedSessions(store, NO_LIVE)).toEqual([]);
    expect(finishedSessions(store, NO_LIVE, inAWhile(9))).toEqual([]);
    expect(finishedSessions(store, NO_LIVE, inAWhile())).toEqual(['s1']);
  });

  test('is finished when its ticket is dropped, or deleted', async () => {
    const dropped = await launched();
    setStatus(dropped.store, dropped.id, 'dropped', USER);
    expect(finishedSessions(dropped.store, NO_LIVE, inAWhile())).toEqual(['s1']);
    const deleted = await launched();
    deleteTicket(deleted.store, deleted.id, USER);
    expect(finishedSessions(deleted.store, NO_LIVE, inAWhile())).toEqual(['s1']);
  });

  test('stays while it works, waits for the owner or went idle a moment ago', async () => {
    const { store, id } = await launched();
    setStatus(store, id, 'done', USER);
    const later = inAWhile();
    for (const status of ['busy', 'waiting', 'unknown']) {
      const live = liveMap({ sessionId: 's1', status, updatedAt: new Date(0).toISOString() });
      expect(finishedSessions(store, live, later)).toEqual([]);
    }
    expect(finishedSessions(store, idleSince(later - MINUTE), later)).toEqual([]);
    expect(finishedSessions(store, idleSince(later - 11 * MINUTE), later)).toEqual(['s1']);
  });

  test('goes while its claim still listens on its approved ticket, before that claim ends by itself', async () => {
    const { store, id } = await launched();
    setStatus(store, id, 'done', USER);
    startListening(store, [id], 's1', process.pid, nowIso());
    const later = inAWhile();
    // What Claude Code reports for a session whose claim runs: its turn over, a background command still running.
    const listening = liveMap({
      sessionId: 's1',
      status: 'shell',
      updatedAt: new Date(later - 11 * MINUTE).toISOString(),
    });
    expect(finishedSessions(store, listening, later)).toEqual(['s1']);
    expect(AFTERWORD_MS).toBeGreaterThan(REST_MS + CLEANUP_EVERY_MS);
  });

  test('stays while another ticket it worked on is open', async () => {
    const { store, id } = await launched();
    const other = createTicket(store, { app: 'storm', title: 'Fix the legend' }, USER);
    claimTicket(store, other.id, agent('s1'), NO_LIVE);
    setStatus(store, id, 'done', USER);
    expect(finishedSessions(store, NO_LIVE, inAWhile())).toEqual([]);
    setStatus(store, other.id, 'done', USER);
    expect(finishedSessions(store, NO_LIVE, inAWhile())).toEqual(['s1']);
  });

  test('stays while Stripbay has a pull request of its ticket to merge', async () => {
    const { store, id } = await launched();
    setStatus(store, id, 'review', agent('s1'));
    writeTx(store, () => linkPr(store, id, PR, agent('s1'), nowIso()));
    setStatus(store, id, 'done', USER);
    expect(finishedSessions(store, NO_LIVE, inAWhile())).toEqual([]);
    markMerged(store, PR);
    expect(finishedSessions(store, NO_LIVE, inAWhile())).toEqual(['s1']);
  });

  test('is removed from Claude Code once, a session the owner started never', async () => {
    const { store, launcher, id } = await launched();
    const mine = createTicket(store, { app: 'storm', title: 'Fix the legend' }, USER);
    claimTicket(store, mine.id, agent('mine'), NO_LIVE);
    for (const ticket of [id, mine.id]) setStatus(store, ticket, 'done', USER);
    backdateEvents(store);
    await removeFinishedSessions(store, launcher, NO_LIVE, new Set());
    await removeFinishedSessions(store, launcher, NO_LIVE, new Set());
    expect(launcher.removed).toEqual(['s1']);
    expect(listJournal(store, { limit: 10 })).toMatchObject([
      { source: 'cleanup', kind: 'action', title: 'Removed the finished session s1', ticketId: id },
    ]);
  });

  test('is left alone once Claude Code refused to remove it', async () => {
    const { store, launcher, id } = await launched();
    setStatus(store, id, 'done', USER);
    backdateEvents(store);
    const refused = new Set<string>();
    launcher.error = 'unpushed commits';
    await removeFinishedSessions(store, launcher, NO_LIVE, refused);
    launcher.error = null;
    await removeFinishedSessions(store, launcher, NO_LIVE, refused);
    expect(listJournal(store, { limit: 10 })).toMatchObject([
      {
        source: 'cleanup',
        kind: 'problem',
        title: 'Session s1 not removed, left alone until the server restarts',
        detail: 'unpushed commits',
        ticketId: id,
      },
    ]);
    expect(launcher.removed).toEqual([]);
    expect(finishedSessions(store, NO_LIVE)).toEqual(['s1']);
  });
});

// As if everything on the tickets happened an hour ago.
function backdateEvents(store: Store): void {
  store.db.run('UPDATE events SET created_at = ?', [new Date(Date.now() - 60 * MINUTE).toISOString()]);
}
