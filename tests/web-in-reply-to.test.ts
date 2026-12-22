import { describe, expect, test } from 'bun:test';
import type { Author, EventKind, TicketEvent, TicketSession } from '../src/core/types';
import { inReplyTo, journaledSince } from '../web/src/ticket/inReplyTo';

describe('what a summary, a question or a request answers', () => {
  test('nothing for an agent that worked on its own', () => {
    const events = [system(1, 'Created', 'user'), agent(2, 'progress'), agent(3, 'summary')];
    expect(ids(events, 3)).toEqual([]);
  });

  test("the owner's words since the last handover, oldest first, not those before it", () => {
    const events = [
      comment(1, 'user'),
      agent(2, 'summary'),
      comment(3, 'user'),
      system(4, 'Status: review → doing', 'user'),
      comment(5, 'user'),
      agent(6, 'summary'),
    ];
    expect(ids(events, 6)).toEqual([3, 5]);
  });

  test('a question is a handover too: a summary after it answers what was said since', () => {
    const events = [comment(1, 'user'), agent(2, 'question'), comment(3, 'user'), agent(4, 'summary')];
    expect(ids(events, 4)).toEqual([3]);
    expect(ids(events, 2)).toEqual([1]);
  });

  test('a request answers what was asked since the last handover, and is no handover itself', () => {
    const events = [
      agent(1, 'summary'),
      comment(2, 'user'),
      agent(3, 'request'),
      system(4, 'Request allowed: Allow the command: git push', 'user'),
      agent(5, 'summary'),
    ];
    expect(ids(events, 3)).toEqual([2]);
    expect(ids(events, 5)).toEqual([2]);
  });

  test("a peer's comment counts, the agent's own correction of its summary does not", () => {
    const events = [agent(1, 'summary'), comment(2, 'agent', OWN), comment(3, 'agent', PEER), agent(4, 'summary')];
    expect(ids(events, 4)).toEqual([3]);
  });

  test('the comment of an agent deleted since is no comment of a peer', () => {
    const deleted = event(3, 'system', 'user', 'Agent deleted: storm - chart', 'former-session');
    const events = [agent(1, 'summary'), comment(2, 'agent', 'former-session'), deleted, agent(4, 'summary')];
    expect(ids(events, 4)).toEqual([]);
  });

  test('what Stripbay read on a pull request counts when it calls for work, not a merge', () => {
    const events = [
      agent(1, 'summary'),
      system(2, 'PR #12: conflict with its base branch', 'stripbay'),
      system(3, 'PR #12: CI failed on 4f2a9c1: test', 'stripbay'),
      system(4, 'PR #12: review from ada (changes requested): rename it', 'stripbay'),
      system(5, 'PR #12 not merged: conflict', 'stripbay'),
      system(6, 'PR #12 merged as 4f2a9c1', 'stripbay'),
      system(7, 'Rewritten by a language model from the text the agent wrote', 'stripbay'),
      agent(8, 'summary'),
    ];
    expect(ids(events, 8)).toEqual([2, 3, 4, 5]);
  });
});

describe('the round an agent still has in hand', () => {
  test('what it was asked since it last handed over, up to now', () => {
    const events = [comment(1, 'user'), agent(2, 'summary'), comment(3, 'user'), agent(4, 'progress')];
    expect(inReplyTo(ticket(events), null).map((each) => each.id)).toEqual([3]);
    expect(inReplyTo(ticket([comment(1, 'user'), agent(2, 'progress')]), null).map((each) => each.id)).toEqual([1]);
  });

  test('what it journaled since: its steps and its own words, no request, nothing of a peer or of the owner', () => {
    const events = [
      agent(1, 'progress'),
      agent(2, 'summary'),
      comment(3, 'user'),
      system(4, 'Status: review → doing', 'user'),
      agent(5, 'problem'),
      agent(6, 'request'),
      comment(7, 'agent', PEER),
      comment(8, 'agent', OWN),
      agent(9, 'decision'),
    ];
    expect(journaledSince(ticket(events)).map((each) => each.id)).toEqual([5, 8, 9]);
    expect(journaledSince(ticket([...events, agent(10, 'question')]))).toEqual([]);
  });
});

const OWN = 'own-session';
const PEER = 'peer-session';

// The ids of what the handover of id `handover` answers, on a ticket worked by the session OWN.
function ids(events: TicketEvent[], handover: number): number[] {
  const awaited = events.find((each) => each.id === handover);
  if (!awaited) throw new Error(`No event ${handover}`);
  return inReplyTo(ticket(events), awaited).map((each) => each.id);
}

function ticket(events: TicketEvent[]): { events: TicketEvent[]; sessions: TicketSession[] } {
  return { events, sessions: [session(OWN)] };
}

function agent(id: number, kind: EventKind): TicketEvent {
  return event(id, kind, 'agent', '', OWN);
}

function comment(id: number, author: Author, sessionId: string | null = null): TicketEvent {
  return event(id, 'comment', author, '', sessionId);
}

function system(id: number, title: string, author: Author): TicketEvent {
  return event(id, 'system', author, title, null);
}

function event(id: number, kind: EventKind, author: Author, title: string, sessionId: string | null): TicketEvent {
  const blank = { body: '', artifacts: [], createdAt: '', handled: null, denied: null, aside: null };
  return { id, ticketId: 'STORM-1', kind, author, title, sessionId, ...blank };
}

function session(sessionId: string): TicketSession {
  const at = '2026-01-01T00:00:00.000Z';
  return {
    ticketId: 'STORM-1',
    sessionId,
    cwd: '/x',
    branch: null,
    name: null,
    firstSeenAt: at,
    lastSeenAt: at,
    seenEventId: 0,
    listening: false,
    claimed: false,
    claimedElsewhere: false,
    live: null,
  };
}
