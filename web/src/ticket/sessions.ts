import { resumeBlocker } from '../../../src/core/resume-rules';
import type { TicketDetail, TicketEvent, TicketSession } from '../../../src/core/types';

// The owner's latest words on the ticket, and the sessions `stripbay claim` passed them on to. Pending while none
// has them yet but a claim listening on the ticket is about to pass them on: `to` names those sessions then.
export interface Delivery {
  eventId: number;
  to: TicketSession[];
  pending: boolean;
}

// The name Claude Code shows for a session, or the start of its id.
export function sessionLabel(session: Pick<TicketSession, 'sessionId' | 'name' | 'live'>): string {
  return session.live?.name ?? session.name ?? session.sessionId.slice(0, 8);
}

// The running session at work on the ticket, whose steps the timeline follows: the one the ticket is in doing
// for, else the one listening on it. Stripbay wakes that one up on a ticket it does not take back (a merge
// blocked, a red CI, a review of its pull request). A listening session busy with another ticket is not on
// this one.
export function workingSession(sessions: TicketSession[]): TicketSession | null {
  const running = sessions.filter((session) => session.live);
  return (
    running.find((session) => session.claimed) ??
    running.find((session) => session.listening && !session.claimedElsewhere) ??
    null
  );
}

// The session a word of the owner wakes up: the one that worked on the ticket last, when no agent listens on
// it and Stripbay can resume that one. Null when his words are heard already, or have nobody to wake.
export function sessionToWake(ticket: Pick<TicketDetail, 'status' | 'sessions'>): TicketSession | null {
  const last = ticket.sessions[0];
  if (!last || ticket.sessions.some((session) => session.listening)) return null;
  return resumeBlocker(ticket, last) === null ? last : null;
}

// A session was told every event of the ticket up to its cursor. Null when the latest words reached no session
// and none listens to pass them on. A side question is no word to a session: a copy of one answers it.
export function latestDelivery(events: TicketEvent[], sessions: TicketSession[]): Delivery | null {
  const words = events.findLast((event) => event.author === 'user' && !NOT_WORDS.has(event.kind));
  if (!words) return null;
  const reached = sessions.filter((session) => session.seenEventId >= words.id);
  if (reached.length) return { eventId: words.id, to: reached, pending: false };
  const listening = sessions.filter((session) => session.listening);
  return listening.length ? { eventId: words.id, to: listening, pending: true } : null;
}

const NOT_WORDS: ReadonlySet<TicketEvent['kind']> = new Set(['system', 'aside']);
