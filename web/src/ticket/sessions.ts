import type { TicketSession } from '../../../src/core/types';

// The name Claude Code shows for a session, or the start of its id.
export function sessionLabel(session: Pick<TicketSession, 'sessionId' | 'name' | 'live'>): string {
  return session.live?.name ?? session.name ?? session.sessionId.slice(0, 8);
}

export function resumeCommand(session: TicketSession): string {
  return `cd ${shellQuote(session.cwd)} && claude --resume ${shellQuote(session.sessionId)}`;
}

function shellQuote(value: string): string {
  return /^[\w@%+=:,./~-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}
