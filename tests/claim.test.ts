import { describe, expect, test } from 'bun:test';
import { checkNotHeld, claimNext, claimTicket, findNext, joinTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { listened, listeningSince, startListening, stopListening } from '../src/core/listeners';
import { createTicket, getTicketDetail, setStatus } from '../src/core/tickets';
import { watchListeners } from '../src/server/listeners';
import { agent, liveMap, NO_LIVE, testStore, until } from './helpers';

describe('claim', () => {
  test('moves the ticket to doing and records the session', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    const claimed = claimTicket(store, id, agent('s1', 'fix/glitch'), NO_LIVE);
    expect(claimed).toMatchObject({ status: 'doing', branch: 'fix/glitch' });
    const detail = getTicketDetail(store, id, NO_LIVE);
    expect(detail.sessions.map((session) => session.sessionId)).toEqual(['s1']);
    expect(detail.events.at(-1)).toMatchObject({ kind: 'system', title: 'Status: todo → doing', sessionId: 's1' });
  });

  test('tells the other tickets of the session that it holds one elsewhere', () => {
    const store = testStore();
    const reviewed = createTicket(store, { app: 'stoic', title: 'reviewed' }, USER).id;
    const next = createTicket(store, { app: 'stoic', title: 'next' }, USER).id;
    claimTicket(store, reviewed, agent('s1'), NO_LIVE);
    setStatus(store, reviewed, 'review', agent('s1'));
    const session = (id: string) => getTicketDetail(store, id, NO_LIVE).sessions[0];
    expect(session(reviewed)).toMatchObject({ claimed: false, claimedElsewhere: false });
    claimTicket(store, next, agent('s1'), NO_LIVE);
    expect(session(reviewed)).toMatchObject({ claimed: false, claimedElsewhere: true });
    expect(session(next)).toMatchObject({ claimed: true, claimedElsewhere: false });
  });

  test('by the same session again is a no-op', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    const live = liveMap({ sessionId: 's1' });
    claimTicket(store, id, agent('s1'), live);
    claimTicket(store, id, agent('s1'), live);
    expect(getTicketDetail(store, id, live).events).toHaveLength(2);
  });

  test('is refused while another running session holds the ticket, unless forced', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    const live = liveMap({ sessionId: 's1', name: 'stoic - glitch' });
    claimTicket(store, id, agent('s1'), live);
    expect(() => claimTicket(store, id, agent('s2'), live)).toThrow('running session "stoic - glitch" (s1)');
    expect(() => claimTicket(store, id, USER, live)).toThrow('take another ticket; --force only if the user asked');
    claimTicket(store, id, agent('s2'), live, true);
    const detail = getTicketDetail(store, id, live);
    expect(detail.events.at(-1)?.title).toBe('Claimed, taking over from "stoic - glitch" (s1)');
    expect(detail.sessions[0]?.sessionId).toBe('s2');
  });

  test('belongs to the claiming session, not to the last session that wrote on it', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    const live = liveMap({ sessionId: 'a' }, { sessionId: 'b' });
    claimTicket(store, id, agent('a', 'fix/a'), live);
    addEntry(store, id, { kind: 'comment', title: 'b passing by' }, agent('b', 'fix/b'));
    expect(claimTicket(store, id, agent('a', 'fix/a'), live).branch).toBe('fix/a');
    expect(() => claimTicket(store, id, agent('c'), liveMap({ sessionId: 'a' }))).toThrow('running session a');
    setStatus(store, id, 'review', USER);
    setStatus(store, id, 'doing', USER);
    expect(claimTicket(store, id, agent('c'), live).status).toBe('doing');
  });

  test('takes over a ticket whose session ended', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    claimTicket(store, id, agent('s1'), NO_LIVE);
    expect(claimTicket(store, id, agent('s2'), NO_LIVE).status).toBe('doing');
  });

  test('accepts blocked, review and backlog tickets', () => {
    const store = testStore();
    for (const status of ['blocked', 'review', 'backlog'] as const) {
      const { id } = createTicket(store, { app: 'stoic', title: status }, USER);
      setStatus(store, id, status, USER);
      expect(claimTicket(store, id, agent('s1'), NO_LIVE).status).toBe('doing');
    }
  });
});

describe('a session listening on a ticket', () => {
  test('holds it whatever its status, for as long as its process runs', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    claimTicket(store, id, agent('s1'), NO_LIVE);
    addEntry(store, id, { kind: 'summary', title: 'Done' }, agent('s1'));
    startListening(store, [id], 's1', process.pid, nowIso());
    expect(getTicketDetail(store, id, NO_LIVE).sessions[0]?.listening).toBe(true);
    expect(() => claimTicket(store, id, agent('s2'), NO_LIVE)).toThrow(`${id} is held by the running session s1`);
    expect(() => checkNotHeld(store, id, agent('s2'), NO_LIVE)).toThrow('leave it a note');
    expect(() => checkNotHeld(store, id, agent('s1'), NO_LIVE)).not.toThrow();

    startListening(store, [id], 's1', await endedPid(), nowIso());
    expect(getTicketDetail(store, id, NO_LIVE).sessions[0]?.listening).toBe(false);
    expect(claimTicket(store, id, agent('s2'), NO_LIVE).status).toBe('doing');
  });

  test('stops listening on a ticket another session takes over, and only on that one', () => {
    const store = testStore();
    const first = createTicket(store, { app: 'stoic', title: 'a' }, USER).id;
    const second = createTicket(store, { app: 'stoic', title: 'b' }, USER).id;
    for (const id of [first, second]) claimTicket(store, id, agent('s1'), NO_LIVE);
    startListening(store, [first, second], 's1', process.pid, nowIso());
    claimTicket(store, first, agent('s2'), NO_LIVE, true);
    expect(listened(store, [first, second], 's1', process.pid)).toEqual({ kept: [second], takenOver: [first] });

    startListening(store, [second], 's1', process.pid + 1, nowIso()); // a newer claim of the session
    expect(listened(store, [second], 's1', process.pid)).toEqual({ kept: [], takenOver: [] });
  });

  test('goes on with the stretch it was in when it starts again soon after, on the same tickets', () => {
    const store = testStore();
    const first = createTicket(store, { app: 'stoic', title: 'a' }, USER).id;
    const second = createTicket(store, { app: 'stoic', title: 'b' }, USER).id;
    claimTicket(store, first, agent('s1'), NO_LIVE);
    const started = '2026-01-01T10:00:00.000Z';
    const at = (minutes: number) => new Date(Date.parse(started) + minutes * 60_000);
    expect(listeningSince(store, [first], 's1', at(0))).toBe(started);
    startListening(store, [first], 's1', process.pid, started);

    stopListening(store, 's1', process.pid, false);
    store.db.query('UPDATE sessions SET last_seen_at = ?').run(at(30).toISOString());
    expect(listeningSince(store, [first], 's1', at(31))).toBe(started);
    expect(listeningSince(store, [first], 's1', at(45))).toBe(at(45).toISOString());
    claimTicket(store, second, agent('s1'), NO_LIVE);
    expect(listeningSince(store, [first, second], 's1', at(31))).toBe(at(31).toISOString());

    startListening(store, [first], 's1', process.pid, started);
    stopListening(store, 's1', process.pid, true);
    expect(listeningSince(store, [first], 's1', at(31))).toBe(at(31).toISOString());
  });

  test('still hears the owner in the middle of a turn, while its monitor starts its claim again', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    claimTicket(store, id, agent('s1'), NO_LIVE);
    const hears = (status: string) =>
      getTicketDetail(store, id, liveMap({ sessionId: 's1', status })).sessions[0]?.listening;
    startListening(store, [id], 's1', process.pid, nowIso());
    stopListening(store, 's1', process.pid, false);
    expect(hears('busy')).toBe(true);
    expect(hears('idle')).toBe(false); // its turn ended without starting it again
    expect(getTicketDetail(store, id, NO_LIVE).sessions[0]?.listening).toBe(false);

    store.db.query('UPDATE sessions SET last_seen_at = ?').run(new Date(Date.now() - 11 * 60_000).toISOString());
    expect(hears('busy')).toBe(false);

    startListening(store, [id], 's1', process.pid, nowIso());
    stopListening(store, 's1', process.pid, true); // nothing left to listen for
    expect(hears('busy')).toBe(false);
  });
});

describe('the server', () => {
  test('tells the pages when a listening process dies without a word', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    claimTicket(store, id, agent('s1'), NO_LIVE);
    const listener = Bun.spawn(['sleep', '30']);
    startListening(store, [id], 's1', listener.pid, nowIso());
    let told = 0;
    const hub = { subscribe: () => () => true, notify: () => void told++, stop: () => {} };
    const stop = watchListeners(store, hub, 5);
    await Bun.sleep(25);
    expect(told).toBe(0);
    listener.kill('SIGKILL');
    await listener.exited;
    await until(() => told > 0);
    await Bun.sleep(25); // told once, not at each look
    stop();
    expect(told).toBe(1);
  });
});

describe('joining a ticket', () => {
  test('claims one that is new to the session or work to take, and leaves its own waiting ones as they are', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    expect(joinTicket(store, id, agent('s1'), NO_LIVE)).toBe(true);
    expect(joinTicket(store, id, agent('s1'), NO_LIVE)).toBe(false);
    for (const status of ['review', 'blocked', 'done'] as const) {
      setStatus(store, id, status, USER);
      expect(joinTicket(store, id, agent('s1'), NO_LIVE)).toBe(false);
      expect(getTicketDetail(store, id, NO_LIVE).status).toBe(status);
    }
    setStatus(store, id, 'todo', USER);
    joinTicket(store, id, agent('s1'), NO_LIVE);
    expect(getTicketDetail(store, id, NO_LIVE).status).toBe('doing');

    setStatus(store, id, 'review', USER);
    expect(joinTicket(store, id, agent('s2'), NO_LIVE)).toBe(true);
    expect(getTicketDetail(store, id, NO_LIVE).status).toBe('doing');
  });

  test('forced, takes a waiting ticket the session knows from the session listening on it', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    joinTicket(store, id, agent('s1'), NO_LIVE);
    joinTicket(store, id, agent('s2'), NO_LIVE);
    setStatus(store, id, 'review', agent('s2'));
    startListening(store, [id], 's2', process.pid, nowIso());
    expect(() => joinTicket(store, id, agent('s1'), NO_LIVE)).toThrow(`${id} is held by the running session s2`);

    expect(joinTicket(store, id, agent('s1'), NO_LIVE, true)).toBe(false);
    expect(listened(store, [id], 's2', process.pid)).toEqual({ kept: [], takenOver: [id] });
    const detail = getTicketDetail(store, id, NO_LIVE);
    expect(detail.status).toBe('review');
    expect(detail.events.at(-1)?.title).toBe('Taken over from s2');
    expect(() => checkNotHeld(store, id, agent('s1'), NO_LIVE)).not.toThrow();
  });

  test('an agent moving a ticket to doing claims it', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    setStatus(store, id, 'doing', agent('s1'));
    const live = liveMap({ sessionId: 's1' });
    expect(() => claimTicket(store, id, agent('s2'), live)).toThrow('held by the running session s1');
  });
});

describe('next', () => {
  test('picks the first todo ticket by priority, then seq', () => {
    const store = testStore();
    createTicket(store, { app: 'stoic', title: 'normal 1' }, USER);
    createTicket(store, { app: 'stoic', title: 'backlog', type: 'idea', priority: 'urgent' }, USER);
    createTicket(store, { app: 'stoic', title: 'high 1', priority: 'high' }, USER);
    createTicket(store, { app: 'stoic', title: 'high 2 bug', priority: 'high', type: 'bug' }, USER);
    expect(findNext(store, 'stoic')?.title).toBe('high 1');
    expect(findNext(store, 'stoic', 'bug')?.title).toBe('high 2 bug');
    expect(findNext(store, 'stoic', 'chore')).toBeNull();
  });

  test('with claim hands out each ticket once', () => {
    const store = testStore();
    createTicket(store, { app: 'stoic', title: 'a' }, USER);
    createTicket(store, { app: 'stoic', title: 'b' }, USER);
    const titles = ['s1', 's2', 's3'].map(
      (session) => claimNext(store, 'stoic', undefined, agent(session), NO_LIVE)?.title,
    );
    expect(titles).toEqual(['a', 'b', undefined]);
  });
});

// The pid of a process that ran and is gone.
async function endedPid(): Promise<number> {
  const child = Bun.spawn(['true']);
  await child.exited;
  return child.pid;
}
