import type { TicketEvent, TicketSession } from '../../../src/core/types';

// The owner's latest words on the ticket, and the sessions `docket claim` passed them on to. Pending while none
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

export function resumeCommand(session: TicketSession): string {
  return `cd ${shellQuote(session.cwd)} && claude --resume ${shellQuote(session.sessionId)}`;
}

// A session was told every event of the ticket up to its cursor. Null when the latest words reached no session
// and none listens to pass them on.
export function latestDelivery(events: TicketEvent[], sessions: TicketSession[]): Delivery | null {
  const words = events.findLast((event) => event.author === 'user' && event.kind !== 'system');
  if (!words) return null;
  const reached = sessions.filter((session) => session.seenEventId >= words.id);
  if (reached.length) return { eventId: words.id, to: reached, pending: false };
  const listening = sessions.filter((session) => session.listening);
  return listening.length ? { eventId: words.id, to: listening, pending: true } : null;
}

function shellQuote(value: string): string {
  return /^[\w@%+=:,./~-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}
