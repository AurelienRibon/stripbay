import { isWaitingStatus } from './status-rules';
import type { TicketDetail, TicketEvent } from './types';

// Rules about deleting an agent from its ticket that need no database: shared by the server and the web UI.

const DELETED = 'Agent deleted: ';

// Whether the ticket goes back to todo without the agent, for another one to take over: it held the ticket in
// doing, or worked on it last and left it to the owner, whose answer would have nobody to go to.
export function leavesToDo(ticket: Pick<TicketDetail, 'status' | 'sessions'>, sessionId: string): boolean {
  if (isWaitingStatus(ticket.status)) return ticket.sessions[0]?.sessionId === sessionId;
  return ticket.sessions.some((session) => session.sessionId === sessionId && session.claimed);
}

export function deletedTitle(name: string): string {
  return `${DELETED}${name}`;
}

// The names of the agents deleted from the ticket, by session id: what they wrote is still in its timeline.
export function deletedAgents(events: TicketEvent[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const { kind, title, sessionId } of events) {
    if (kind === 'system' && sessionId && title.startsWith(DELETED)) names.set(sessionId, title.slice(DELETED.length));
  }
  return names;
}
