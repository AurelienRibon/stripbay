import { openStore, type Store } from '../core/db';
import { eventRef } from '../core/event-refs';
import { openRequests } from '../core/requests';
import type { TicketEvent } from '../core/types';
import { hintLine } from '../core/ticket-text';

// The owner may allow a request in the agent's session, where Stripbay does not see it, and the agent's attention
// then goes to what he allowed. So the requests still open are told again whenever the agent gets back to the
// ticket (its claim starts, it journals a step, it hands the ticket over), each with the command that closes it.

const CLOSE_HINT = 'Allowed in your session, or no longer needed: close it before going on';
// A request the question asks again would leave the owner two places to answer it.
const CLOSE_AFTER_QUESTION_HINT =
  'Asked again by your question, allowed in your session, or no longer needed: close it';

// "STORM-24 open request e2458: <title>", then the command that closes it. `except`: a request just made, whose
// command was printed with it. `hint`: when to close it.
export function requestReminders(
  store: Store,
  ticketId: string,
  except: number | null = null,
  hint = CLOSE_HINT,
): string[] {
  return openRequests(store, ticketId)
    .filter((request) => request.id !== except)
    .flatMap((request) => [
      `${ticketId} open request ${eventRef(request.id)}: ${request.title}`,
      hintLine(`${hint}, ${closeCommand(request)}`),
    ]);
}

// What an agent's entry prints, followed by the other requests still open on its ticket.
export function withReminders(said: string, entry: TicketEvent): string {
  if (entry.author !== 'agent') return said;
  const hint = entry.kind === 'question' ? CLOSE_AFTER_QUESTION_HINT : CLOSE_HINT;
  return [said, ...requestReminders(openStore(), entry.ticketId, entry.id, hint)].join('\n');
}

export function closeCommand(request: Pick<TicketEvent, 'ticketId' | 'id'>): string {
  return `stripbay request ${request.ticketId} --close ${eventRef(request.id)} "<what unblocked you>"`;
}
