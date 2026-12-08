import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/core/apps';
import { USER } from '../src/core/context';
import { listJournal } from '../src/core/stripbay-journal';
import { addEntry } from '../src/core/journal';
import { createTicket, setStatus } from '../src/core/tickets';
import type { ChangeHub } from '../src/server/changes';
import type { RunningSession } from '../src/core/live';
import { journaledNotifier, notifyHandovers, type Notice } from '../src/server/notify';
import { stalledCheck } from '../src/server/stalled';
import { agent, liveMap, testStore } from './helpers';

describe('notifications', () => {
  test('tell the owner when an agent asks a question or hands a ticket over, once each', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Chart glitch' }, USER);
    addEntry(store, id, { kind: 'question', title: 'Asked before the server started' }, agent('s1'));
    const { hub, notices } = watch(store);

    setStatus(store, id, 'doing', agent('s1'));
    addEntry(store, id, { kind: 'progress', title: 'Reproduced' }, agent('s1'));
    addEntry(store, id, { kind: 'comment', title: 'Any news?' }, USER);
    hub.notify();
    expect(notices).toEqual([]);

    addEntry(store, id, { kind: 'request', title: 'Allow the deploy command' }, agent('s1'));
    hub.notify();
    addEntry(store, id, { kind: 'question', title: 'Dark mode too?' }, agent('s1'));
    hub.notify();
    addEntry(store, id, { kind: 'summary', title: 'Fixed the glitch' }, agent('s1'));
    hub.notify();
    hub.notify();
    expect(notices.map((notice) => [notice.subtitle, notice.body])).toEqual([
      [`${id} has a request`, 'Allow the deploy command'],
      [`${id} needs your answer`, 'Dark mode too?'],
      [`${id} is ready for review`, 'Fixed the glitch'],
    ]);
  });

  test('tell the owner when an agent answers on a ticket he approved, not when it comments on an open one', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Chart glitch' }, USER);
    const { hub, notices } = watch(store);
    addEntry(store, id, { kind: 'comment', title: 'A note for the next session' }, agent('s1'));
    hub.notify();
    expect(notices).toEqual([]);

    setStatus(store, id, 'done', USER);
    await Bun.sleep(5);
    addEntry(store, id, { kind: 'comment', title: 'Is the server up?' }, USER);
    addEntry(store, id, { kind: 'comment', title: 'Deployed, it answers on /health' }, agent('s1'));
    hub.notify();
    expect(notices.map((notice) => [notice.subtitle, notice.body])).toEqual([
      [`${id} has an answer`, 'Deployed, it answers on /health'],
    ]);
  });

  test('show the app, its color, and open the ticket on a click', () => {
    const store = testStore();
    createApp(store, { key: 'luck', name: 'Luck', prefix: 'LUCK', color: '#0ea5e9' });
    const { id } = createTicket(store, { app: 'luck', title: 'Draw' }, USER);
    const { hub, notices } = watch(store);
    addEntry(store, id, { kind: 'summary', title: 'Drawn' }, agent('s1'));
    hub.notify();
    expect(notices).toEqual([
      {
        ticketId: 'LUCK-1',
        title: 'Luck',
        subtitle: 'LUCK-1 is ready for review',
        body: 'Drawn',
        color: '#0ea5e9',
        badge: 'L',
        path: '/t/LUCK-1',
      },
    ]);
  });

  test('name a ticket of a private app by its id only', () => {
    const store = testStore();
    createApp(store, { key: 'secret', name: 'Secret', prefix: 'SEC', private: true });
    const { id } = createTicket(store, { app: 'secret', title: 'Hush' }, USER);
    const { hub, notices } = watch(store);
    addEntry(store, id, { kind: 'summary', title: 'Done with the hush thing' }, agent('s1'));
    hub.notify();
    expect(notices.map(({ title, subtitle, body }) => [title, subtitle, body])).toEqual([
      ['Stripbay', 'SEC-1 is ready for review', ''],
    ]);
  });

  test('are journaled, about their ticket', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Chart glitch' }, USER);
    const sent: Notice[] = [];
    const hub = changeHub();
    notifyHandovers(
      store,
      hub,
      journaledNotifier(store, (notice) => sent.push(notice)),
    );
    addEntry(store, id, { kind: 'summary', title: 'Fixed the glitch' }, agent('s1'));
    hub.notify();
    expect(sent).toHaveLength(1);
    expect(listJournal(store, { limit: 10 })).toMatchObject([
      {
        source: 'notify',
        kind: 'action',
        title: `Notified: ${id} is ready for review`,
        detail: 'Fixed the glitch',
        ticketId: id,
      },
    ]);
  });
});

describe('sessions stopped on an API error', () => {
  const failed = { message: 'API Error: 403 Attention Required!', at: '2026-11-13T09:48:16.521Z' };

  test('tell the owner once when the agent of a ticket stops, and again only after it answered', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Chart glitch' }, USER);
    addEntry(store, id, { kind: 'progress', title: 'Reproduced' }, agent('s1'));
    const { check, notices, sessions } = watchSessions(store);

    sessions.set({ sessionId: 's1', status: 'idle', apiError: failed });
    check();
    check();
    // Woken up by an event during the outage: it fails the same way.
    sessions.set({ sessionId: 's1', status: 'busy' });
    check();
    sessions.set({ sessionId: 's1', status: 'idle', apiError: { ...failed, at: '2026-11-13T10:18:00.000Z' } });
    check();
    expect(notices).toEqual([
      {
        ticketId: id,
        title: 'STORM',
        subtitle: `${id} agent stopped on an error`,
        body: '',
        color: expect.any(String),
        badge: 'S',
        path: `/t/${id}`,
      },
    ]);

    sessions.set({ sessionId: 's1', status: 'idle' });
    check();
    sessions.set({ sessionId: 's1', status: 'shell', apiError: failed });
    check();
    expect(notices).toHaveLength(2);
  });

  test('tell the pages whenever the stopped sessions change, with or without a ticket', () => {
    const store = testStore();
    const { check, notices, sessions, changes } = watchSessions(store);
    check();
    expect(changes()).toBe(0);

    sessions.set({ sessionId: 'untracked', status: 'idle', apiError: failed });
    check();
    check();
    expect(changes()).toBe(1);
    sessions.set({ sessionId: 'untracked', status: 'busy' });
    check();
    expect(changes()).toBe(2);
    expect(notices).toEqual([]);
  });

  test('name the open ticket of the session, and keep quiet about one stopped before the server started', () => {
    const store = testStore();
    createApp(store, { key: 'secret', name: 'Secret', prefix: 'SEC', private: true });
    const closed = createTicket(store, { app: 'storm', title: 'Old' }, USER);
    const open = createTicket(store, { app: 'secret', title: 'Hush' }, USER);
    addEntry(store, open.id, { kind: 'progress', title: 'p' }, agent('s1'));
    addEntry(store, closed.id, { kind: 'progress', title: 'p' }, agent('s1'));
    setStatus(store, closed.id, 'done', USER);
    addEntry(store, open.id, { kind: 'progress', title: 'p' }, agent('s0'));
    const { check, notices, sessions } = watchSessions(store, { sessionId: 's0', status: 'idle', apiError: failed });

    sessions.set({ sessionId: 's1', status: 'idle', apiError: failed });
    check();
    expect(notices.map(({ title, subtitle, body }) => [title, subtitle, body])).toEqual([
      ['Stripbay', `${open.id} agent stopped on an error`, ''],
    ]);
  });
});

// The running sessions the test sets by hand, one look at them at a time, and what came out of it.
function watchSessions(store: ReturnType<typeof testStore>, ...running: Partial<RunningSession>[]) {
  let live = liveMap(...running);
  let changes = 0;
  const notices: Notice[] = [];
  const hub: ChangeHub = { subscribe: () => () => true, notify: () => changes++, stop: () => {} };
  const check = stalledCheck(
    store,
    hub,
    () => live,
    (notice) => notices.push(notice),
  );
  const sessions = { set: (...next: Partial<RunningSession>[]) => (live = liveMap(...next)) };
  return { check, notices, sessions, changes: () => changes };
}

// A change hub the test fires by hand, and what the owner was told.
function watch(store: ReturnType<typeof testStore>): { hub: ChangeHub; notices: Notice[] } {
  const hub = changeHub();
  const notices: Notice[] = [];
  notifyHandovers(store, hub, (notice) => notices.push(notice));
  return { hub, notices };
}

// Changes told by hand.
function changeHub(): ChangeHub {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify: () => listeners.forEach((listener) => listener()),
    stop: () => {},
  };
}
