import { reactive } from 'vue';
import type { Ticket } from '../../../src/core/types';

// The agents being launched, by ticket id, shared by every page: launched from the ticket's page, the agent
// starts while the list comes back, and the list's button must show it spinning too.
//
// `launched`: the server took it, the ticket moves to Doing and its list button goes away at the next refresh.
// It spins until then, and is forgotten when that button goes. One mounted later, on a ticket back to Todo,
// starts fresh.
type Launch = 'pending' | 'launched';

const launches = reactive(new Map<string, Launch>());

// An agent starting on the ticket: launched from a page, or chosen with the new ticket and waiting for its rewrite.
export function isLaunching(ticket: Pick<Ticket, 'id' | 'pendingAgent' | 'startAt'>): boolean {
  return launches.has(ticket.id) || (ticket.pendingAgent !== null && ticket.startAt === null);
}

export function startLaunch(ticketId: string): void {
  launches.set(ticketId, 'pending');
}

export function endLaunch(ticketId: string, launched: boolean): void {
  if (launched) launches.set(ticketId, 'launched');
  else launches.delete(ticketId);
}

// For the list's button, as it mounts and unmounts.
export function forgetLaunched(ticketId: string): void {
  if (launches.get(ticketId) === 'launched') launches.delete(ticketId);
}
