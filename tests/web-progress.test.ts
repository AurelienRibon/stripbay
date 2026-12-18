import { describe, expect, test } from 'bun:test';
import type { Author, EventKind, TicketEvent, TicketSession, TicketStatus } from '../src/core/types';
import { agentState, progressOf, threadWithWords, type ThreadItem } from '../web/src/ticket/progress';

describe('where a ticket in the hands of an agent stands', () => {
  test('what the agent was asked and what it journaled in the round it has in hand, as they came', () => {
    const events = [
      event(1, 'progress', 'agent'),
      event(2, 'summary', 'agent'),
      event(3, 'comment', 'user'),
      event(4, 'system', 'user'),
      event(5, 'progress', 'agent'),
      event(6, 'comment', 'user'),
      event(7, 'problem', 'agent'),
    ];
    const progress = progressOf(ticket('doing', events));
    expect(progress?.thread.map(told)).toEqual(['asked 3', 'step 5', 'asked 6', 'step 7']);
    expect(progress?.since).toBe(at(3));
  });

  test('its last three steps, the ones before them counted where they were', () => {
    const events = [event(1, 'comment', 'user'), ...[2, 3, 4, 5, 6].map((each) => event(each, 'progress', 'agent'))];
    const thread = progressOf(ticket('doing', events))?.thread ?? [];
    expect(thread.map(told)).toEqual(['asked 1', 'earlier 3', 'step 4', 'step 5', 'step 6']);
    expect(thread[1]).toMatchObject({ count: 2 });
    expect(progressOf(ticket('doing', events.slice(0, 4)))?.thread.map(told)).toEqual([
      'asked 1',
      'step 2',
      'step 3',
      'step 4',
    ]);
  });

  test('under a request of the agent, which quotes what it was asked, only its steps', () => {
    const events = [event(1, 'comment', 'user'), event(2, 'progress', 'agent'), event(3, 'request', 'agent')];
    const progress = progressOf(ticket('doing', events));
    expect(progress?.thread.map(told)).toEqual(['step 2']);
    const handled = { ...event(3, 'request', 'agent'), handled: { at: at(4), by: 'user' as const } };
    expect(progressOf(ticket('doing', [...events.slice(0, 2), handled]))?.thread.map(told)).toEqual([
      'asked 1',
      'step 2',
    ]);
  });

  test('a first round began with the ticket, another when the owner sent it back, with words or not', () => {
    expect(progressOf(ticket('doing', [event(1, 'comment', 'user'), event(2, 'progress', 'agent')]))?.since).toBe(
      CREATED,
    );
    const handedOver = [event(1, 'summary', 'agent'), event(2, 'system', 'agent')];
    expect(progressOf(ticket('doing', handedOver))?.since).toBe(at(1));
    expect(progressOf(ticket('doing', [...handedOver, event(4, 'system', 'user')]))?.since).toBe(at(4));
  });

  test('a ticket to do only once the owner sent it back with words, no other status', () => {
    const sentBack = [event(1, 'question', 'agent'), event(2, 'comment', 'user')];
    expect(progressOf(ticket('todo', sentBack))?.thread.map(told)).toEqual(['asked 2']);
    expect(progressOf(ticket('todo', [event(1, 'comment', 'user')]))).toBeNull();
    expect(progressOf(ticket('todo', [event(1, 'summary', 'agent')]))).toBeNull();
    for (const status of ['backlog', 'blocked', 'review', 'done', 'dropped'] as const) {
      expect(progressOf(ticket(status, sentBack))).toBeNull();
    }
  });

  test('the last words of the agent where they came: what the owner answered them goes under', () => {
    const events = [event(1, 'summary', 'agent'), event(5, 'comment', 'user'), event(9, 'comment', 'user')];
    const progress = progressOf(ticket('doing', events));
    if (!progress) throw new Error('No progress');
    expect(threadWithWords(progress, { text: 'Waiting for you.', at: at(6) }).map(told)).toEqual([
      'asked 5',
      'said 6',
      'asked 9',
    ]);
    expect(threadWithWords(progress, { text: 'On it.', at: at(10) }).map(told)).toEqual([
      'asked 5',
      'asked 9',
      'said 10',
    ]);
  });

  test('the words of the agent count from the start of the round: older ones tell of the one before', () => {
    const events = [event(1, 'summary', 'agent'), event(5, 'comment', 'user'), event(9, 'comment', 'user')];
    const progress = progressOf(ticket('doing', events));
    if (!progress) throw new Error('No progress');
    expect(threadWithWords(progress, { text: 'Handing over.', at: at(4) }).map(told)).toEqual(['asked 5', 'asked 9']);
    expect(threadWithWords(progress, null).map(told)).toEqual(['asked 5', 'asked 9']);
  });
});

describe('what the agent of a ticket is at, in words', () => {
  const doing = { status: 'doing' as const, sessions: [] };

  test('no agent, one whose transcript was not read yet, then what its ticker says', () => {
    expect(agentState(doing, null, null).label).toBe('no agent at work');
    expect(agentState({ ...doing, status: 'todo' }, null, null).label).toBe('no agent took it yet');
    expect(agentState(doing, session(false), null).label).toBe('an agent is on it');
    expect(agentState(doing, session(false), 'working')).toEqual({ label: 'the agent is working', tone: 'muted' });
    expect(agentState(doing, session(true), 'waiting').tone).toBe('amber');
    expect(agentState(doing, session(true), 'stalled').tone).toBe('red');
  });

  test('idle, it says whether it hears the owner', () => {
    expect(agentState(doing, session(false), 'idle').label).toBe('the agent is idle');
    expect(agentState(doing, session(true), 'idle').label).toBe('the agent is idle, and hears your comments');
  });
});

const CREATED = '2026-01-01T00:00:00.000Z';

function told(item: ThreadItem): string {
  if (item.kind === 'said') return `said ${(Date.parse(item.words.at) - Date.parse(CREATED)) / 60_000}`;
  return `${item.kind} ${item.event.id}`;
}

// Event `n` was written `n` minutes after the ticket.
function at(n: number): string {
  return new Date(Date.parse(CREATED) + n * 60_000).toISOString();
}

function ticket(status: TicketStatus, events: TicketEvent[]) {
  return { status, events, sessions: [session(false)], createdAt: CREATED };
}

function event(n: number, kind: EventKind, author: Author): TicketEvent {
  const blank = { title: '', body: '', artifacts: [], handled: null, denied: null, aside: null };
  return {
    id: n,
    ticketId: 'STORM-1',
    kind,
    author,
    sessionId: author === 'agent' ? 'own' : null,
    createdAt: at(n),
    ...blank,
  };
}

function session(listening: boolean): TicketSession {
  return {
    ticketId: 'STORM-1',
    sessionId: 'own',
    cwd: '/x',
    branch: null,
    name: null,
    firstSeenAt: CREATED,
    lastSeenAt: CREATED,
    seenEventId: 0,
    listening,
    claimed: true,
    claimedElsewhere: false,
    live: null,
  };
}
