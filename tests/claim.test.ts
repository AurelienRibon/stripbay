import { describe, expect, test } from 'bun:test';
import { claimNext, claimTicket, findNext } from '../src/core/claim';
import { USER } from '../src/core/context';
import { addEntry } from '../src/core/journal';
import { createTicket, getTicketDetail, setStatus } from '../src/core/tickets';
import { agent, liveMap, NO_LIVE, testStore } from './helpers';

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
