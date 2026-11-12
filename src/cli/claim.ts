import { resolveApp } from '../core/apps';
import { claimNext, claimTicket, findNext } from '../core/claim';
import { readCaller } from '../core/context';
import { openStore, type Store } from '../core/db';
import { readLiveSessions, type LiveMap } from '../core/live';
import { DEFAULT_EVENTS } from '../core/ticket-text';
import { listTickets } from '../core/tickets';
import { TICKET_TYPES, type TicketStatus, type TicketType } from '../core/types';
import { parseEnum } from '../core/validate';
import { arg, expectPositionals, JSON_OPTION, parseCommand } from './args';
import { renderTicket } from './show';

// docket claim <id> [--force]
export function claim(args: string[]): string {
  const { values, positionals } = parseCommand(args, { force: { type: 'boolean' }, ...JSON_OPTION });
  expectPositionals('claim', positionals, 1, 1);
  const store = openStore();
  const live = readLiveSessions();
  const ticket = claimTicket(store, arg(positionals, 0), readCaller(live), live, values.force ?? false);
  return renderTicket(store, ticket.id, live, { json: values.json ?? false, events: DEFAULT_EVENTS });
}

// docket next [app] [-t type] [--claim]
export function next(args: string[]): string {
  const { values, positionals } = parseCommand(args, {
    type: { type: 'string', short: 't' },
    claim: { type: 'boolean' },
    ...JSON_OPTION,
  });
  expectPositionals('next', positionals, 0, 1);
  const store = openStore();
  const app = resolveApp(store, positionals[0], process.cwd());
  const type = values.type === undefined ? undefined : parseEnum(values.type, TICKET_TYPES, 'type');
  const live = readLiveSessions();
  const ticket = values.claim
    ? claimNext(store, app.key, type, readCaller(live), live)
    : findNext(store, app.key, type);
  if (!ticket) return values.json ? 'null' : nothingNext(store, app.key, type, live);
  return renderTicket(store, ticket.id, live, { json: values.json ?? false, events: DEFAULT_EVENTS });
}

const NOT_READY_SHOWN = 5;
const NOT_READY: Partial<Record<TicketStatus, string>> = {
  blocked: 'blocked, waiting for the user',
  review: 'review',
  doing: 'doing',
};

// "No todo bug in airbuilding. Not ready: AIR-4 (blocked, waiting for the user), AIR-7 (review)."
function nothingNext(store: Store, appKey: string, type: TicketType | undefined, live: LiveMap): string {
  const statuses: TicketStatus[] = ['blocked', 'review', 'doing'];
  const waiting = listTickets(store, { app: appKey, type, statuses }, live).sort(
    (a, b) => statuses.indexOf(a.status) - statuses.indexOf(b.status),
  );
  const listed = waiting.slice(0, NOT_READY_SHOWN).map((ticket) => `${ticket.id} (${NOT_READY[ticket.status]})`);
  if (waiting.length > NOT_READY_SHOWN) listed.push(`${waiting.length - NOT_READY_SHOWN} more`);
  const none = `No todo ${type ?? 'ticket'} in ${appKey}.`;
  return listed.length ? `${none} Not ready: ${listed.join(', ')}.` : none;
}
