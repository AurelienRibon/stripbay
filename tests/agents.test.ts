import { describe, expect, test } from 'bun:test';
import { listAgents, workingByApp } from '../src/core/agents';
import { createApp, updateApp } from '../src/core/apps';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { recordLaunchedSession } from '../src/core/launched';
import { startListening, stopListening } from '../src/core/listeners';
import { linkPr } from '../src/core/prs';
import { createTicket, setStatus } from '../src/core/tickets';
import type { ChangeHub } from '../src/server/changes';
import { startServer } from '../src/server/main';
import { workingCheck } from '../src/server/working';
import { agent, liveMap, NO_LIVE, tempDir, testStore } from './helpers';

const DAY_MS = 24 * 3_600_000;

describe('agents', () => {
  test('list a running session with its tickets, the open ones first', () => {
    const store = testStore();
    const closed = createTicket(store, { app: 'stoic', title: 'Closed' }, USER).id;
    const open = createTicket(store, { app: 'stoic', title: 'Open' }, USER).id;
    claimTicket(store, open, agent('s1', 'fix/open'), NO_LIVE);
    claimTicket(store, closed, agent('s1', 'fix/closed'), NO_LIVE);
    setStatus(store, closed, 'done', USER);
    store.db.run(`UPDATE sessions SET last_seen_at = '2026-01-01T00:00:00.000Z' WHERE ticket_id = ?`, [open]);
    const apiError = { message: 'API Error: 403', at: '2026-01-01T00:00:00.000Z' };
    const live = liveMap({
      sessionId: 's1',
      name: 'stoic - open',
      cwd: '/work',
      status: 'idle',
      jobId: 'job1',
      apiError,
    });

    const [found, ...others] = listAgents(store, live);
    expect(others).toEqual([]);
    expect(found).toMatchObject({
      sessionId: 's1',
      name: 'stoic - open',
      cwd: '/work',
      app: 'stoic',
      branch: 'fix/closed', // the last one it told
      live: { pid: process.pid, status: 'idle', name: 'stoic - open', jobId: 'job1', setup: null, apiError },
      launched: false,
      lastEntry: null,
    });
    expect(found?.tickets.map((ticket) => [ticket.id, ticket.status, ticket.claimed])).toEqual([
      [open, 'doing', true],
      [closed, 'done', false],
    ]);
  });

  test('tell what a session last journaled, its pull requests, and whether it listens and was launched', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    claimTicket(store, id, agent('s1'), NO_LIVE);
    addEntry(store, id, { kind: 'progress', title: 'First step' }, agent('s1'));
    addEntry(store, id, { kind: 'problem', title: 'It broke' }, agent('s1'));
    addEntry(store, id, { kind: 'comment', title: 'A word of the owner' }, USER);
    linkPr(store, id, 'https://github.com/me/stoic/pull/4', agent('s1'), nowIso());
    startListening(store, [id], 's1', process.pid, nowIso());
    recordLaunchedSession(store, 's1', nowIso());

    const [found] = listAgents(store, liveMap({ sessionId: 's1' }));
    expect(found?.lastEntry).toMatchObject({ ticketId: id, kind: 'problem', title: 'It broke' });
    expect(found?.launched).toBe(true);
    expect(found?.tickets).toMatchObject([{ id, listening: true, prs: [{ number: 4 }] }]);

    stopListening(store, 's1', process.pid, false); // its monitor ended the claim in the middle of a turn
    const hears = (status: string) => listAgents(store, liveMap({ sessionId: 's1', status }))[0]?.tickets[0]?.listening;
    expect(hears('busy')).toBe(true);
    expect(hears('idle')).toBe(false);
  });

  test('list a running session no ticket knows, under the app of its folder', () => {
    const store = testStore();
    const folder = tempDir();
    updateApp(store, 'stoic', { paths: [folder] });
    const live = liveMap(
      { sessionId: 'inside', cwd: folder, updatedAt: '2026-01-02T00:00:00.000Z' },
      { sessionId: 'elsewhere', cwd: '/nowhere', updatedAt: '2026-01-01T00:00:00.000Z' },
    );

    expect(listAgents(store, live)).toMatchObject([
      { sessionId: 'inside', app: 'stoic', branch: null, tickets: [], activeAt: '2026-01-02T00:00:00.000Z' },
      { sessionId: 'elsewhere', app: null, tickets: [] },
    ]);
  });

  test('keep a session that ended for a day, and for as long as it holds a ticket', () => {
    const store = testStore();
    const held = createTicket(store, { app: 'stoic', title: 'Held' }, USER).id;
    const handed = createTicket(store, { app: 'stoic', title: 'Handed over' }, USER).id;
    claimTicket(store, held, agent('holder'), NO_LIVE);
    claimTicket(store, handed, agent('finished'), NO_LIVE);
    setStatus(store, handed, 'review', agent('finished'));
    const ids = (now: number) => listAgents(store, NO_LIVE, now).map((each) => each.sessionId);

    expect(ids(Date.now()).sort()).toEqual(['finished', 'holder']);
    expect(listAgents(store, NO_LIVE)[0]?.live).toBeNull();
    expect(ids(Date.now() + 2 * DAY_MS)).toEqual(['holder']);
  });

  test('count the agents working on a turn in each app, under the app the page shows them in', () => {
    const store = testStore();
    const folder = tempDir();
    createApp(store, { key: 'loto', name: 'Loto', prefix: 'LOTO', paths: [folder] });
    const open = createTicket(store, { app: 'stoic', title: 'Open' }, USER).id;
    const closed = createTicket(store, { app: 'loto', title: 'Closed' }, USER).id;
    claimTicket(store, open, agent('ticketed'), NO_LIVE);
    claimTicket(store, closed, agent('ticketed'), NO_LIVE);
    setStatus(store, closed, 'done', USER);
    claimTicket(store, open, agent('resting'), NO_LIVE);
    const live = liveMap(
      { sessionId: 'ticketed', cwd: folder, status: 'busy' },
      { sessionId: 'in-folder', cwd: folder, status: 'busy' },
      { sessionId: 'resting', status: 'idle' },
      { sessionId: 'elsewhere', cwd: '/nowhere', status: 'busy' },
    );

    expect(workingByApp(store, live)).toEqual(
      new Map([
        ['stoic', 1],
        ['loto', 1],
      ]),
    );
    expect(listAgents(store, live).find((each) => each.sessionId === 'ticketed')?.app).toBe('stoic');
  });

  test('tell the pages whenever the number of agents at work in an app changes', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    claimTicket(store, id, agent('s1'), NO_LIVE);
    let live = liveMap({ sessionId: 's1', status: 'idle' });
    let changes = 0;
    const hub: ChangeHub = { subscribe: () => () => true, notify: () => changes++, stop: () => {} };
    const check = workingCheck(store, hub, () => live);

    check();
    expect(changes).toBe(0);
    live = liveMap({ sessionId: 's1', status: 'busy' });
    check();
    check();
    expect(changes).toBe(1);
    live = liveMap({ sessionId: 's1', status: 'waiting' });
    check();
    expect(changes).toBe(2);
  });

  test('are served on /api/agents', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    claimTicket(store, id, agent('s1'), NO_LIVE);
    const server = startServer({ store, port: 0 });
    try {
      // The server reads the sessions of this machine too: only the one of the ticket is looked for.
      const response = await fetch(`${server.url}/api/agents`);
      const mine = expect.objectContaining({
        sessionId: 's1',
        app: 'stoic',
        tickets: [expect.objectContaining({ id })],
      });
      expect(await response.json()).toEqual(expect.arrayContaining([mine]));
    } finally {
      await server.stop();
    }
  });
});
