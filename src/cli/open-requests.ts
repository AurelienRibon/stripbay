import { openStore, type Store } from '../core/db';
import { eventRef } from '../core/event-refs';
import { openRequests } from '../core/requests';
import type { TicketEvent } from '../core/types';
import { hintLine } from '../core/ticket-text';

// The owner may allow a request in the agent's session, where Docket does not see it, and the agent's attention
// then goes to what he allowed. So the requests still open are told again whenever the agent gets back to the
// ticket (its claim starts, it journals a step, it hands the ticket over), each with the command that closes it.

// "STOIC-24 open request e2458: <title>", then the command that closes it. `except`: a request just made, whose
// command was printed with it.
export function requestReminders(store: Store, ticketId: string, except: number | null = null): string[] {
  return openRequests(store, ticketId)
    .filter((request) => request.id !== except)
    .flatMap((request) => [
      `${ticketId} open request ${eventRef(request.id)}: ${request.title}`,
      hintLine(`Allowed in your session, or no longer needed: close it before going on, ${closeCommand(request)}`),
    ]);
}

// What an agent's entry prints, followed by the other requests still open on its ticket.
export function withReminders(said: string, entry: TicketEvent): string {
  if (entry.author !== 'agent') return said;
  return [said, ...requestReminders(openStore(), entry.ticketId, entry.id)].join('\n');
}

export function closeCommand(request: Pick<TicketEvent, 'ticketId' | 'id'>): string {
  return `docket request ${request.ticketId} --close ${eventRef(request.id)} "<what unblocked you>"`;
}
