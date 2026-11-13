import type { TicketEvent, TicketSession } from '../../../src/core/types';

// The owner's latest words on the ticket, and the sessions `docket claim` passed them on to.
export interface Delivery {
  eventId: number;
  to: TicketSession[];
}

// The name Claude Code shows for a session, or the start of its id.
export function sessionLabel(session: Pick<TicketSession, 'sessionId' | 'name' | 'live'>): string {
  return session.live?.name ?? session.name ?? session.sessionId.slice(0, 8);
}

export function resumeCommand(session: TicketSession): string {
  return `cd ${shellQuote(session.cwd)} && claude --resume ${shellQuote(session.sessionId)}`;
}

// A session was told every event of the ticket up to its cursor. Null until the latest words reached one.
export function latestDelivery(events: TicketEvent[], sessions: TicketSession[]): Delivery | null {
  const words = events.findLast((event) => event.author === 'user' && event.kind !== 'system');
  const to = words ? sessions.filter((session) => session.seenEventId >= words.id) : [];
  return words && to.length ? { eventId: words.id, to } : null;
}

function shellQuote(value: string): string {
  return /^[\w@%+=:,./~-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}
