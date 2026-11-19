import { parseStatusChange } from './status-rules';
import type { TicketEvent } from './types';

// What of a timeline an agent is told by default (ticket-text.ts): what someone wrote, and the system events that
// tell something the rest of the ticket does not.

// The title of the event a rewrite leaves, the text as written in its body. The UI appends "by you" to the first.
export const REWRITTEN_TYPED = 'Rewritten by a language model from the line typed';
export const REWRITTEN_WRITTEN = 'Rewritten by a language model from the text the agent wrote';

// The event that keeps the text a ticket was rewritten from.
export function isRewrite(event: Pick<TicketEvent, 'kind' | 'title'>): boolean {
  return event.kind === 'system' && (event.title === REWRITTEN_TYPED || event.title === REWRITTEN_WRITTEN);
}

// A system event that only records a step the ticket shows elsewhere: in its header (created, pull requests,
// sessions), or by the entry next to it (the summary of an agent sends the ticket to review). One that came
// with words stays.
export function isBookkeeping(event: Pick<TicketEvent, 'kind' | 'author' | 'title' | 'body'>): boolean {
  if (event.kind !== 'system') return false;
  if (parseStatusChange(event.title)) return event.author === 'agent' && !event.body.trim();
  return RECORDS.test(event.title);
}

// As written by tickets.ts, prs.ts, launch.ts, resume.ts, delete-agent.ts, claim.ts, tidy.ts and cli/resolve.ts.
const RECORDS =
  /^(Created$|Linked PR #|Unlinked PR #|Agent (launched|resumed|stopped|deleted): |Claimed|Fixing PR #|Tidied up after PR #|Resolved t\d+ on PR #)/;
