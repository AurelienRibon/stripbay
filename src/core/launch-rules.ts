import type { Ticket, TicketSession, TicketStatus } from './types';

// Rules about launching an agent that need no database: shared by the server and the web UI.

// A ticket still to do, or one whose agent is gone.
const LAUNCHABLE: TicketStatus[] = ['backlog', 'todo', 'doing'];

export function isLaunchable(status: TicketStatus): boolean {
  return LAUNCHABLE.includes(status);
}

// Whether the UI offers to launch an agent on the ticket: still to do, or in progress with its agent gone.
export function awaitsAgent(ticket: Pick<Ticket, 'status'> & { sessions: Pick<TicketSession, 'live'>[] }): boolean {
  if (!isLaunchable(ticket.status)) return false;
  return ticket.status !== 'doing' || !ticket.sessions.some((session) => session.live);
}
