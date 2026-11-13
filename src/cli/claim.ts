import { resolveApp } from '../core/apps';
import { claimNext, findNext, joinTicket } from '../core/claim';
import { readCaller } from '../core/context';
import { openStore, type Store } from '../core/db';
import { DocketError } from '../core/errors';
import { listeningSince } from '../core/listeners';
import { readLiveSessions, type LiveMap } from '../core/live';
import { hasWorkedOn } from '../core/sessions';
import { DEFAULT_EVENTS } from '../core/ticket-text';
import { getTicket, listTickets } from '../core/tickets';
import { TICKET_TYPES, type TicketStatus, type TicketType } from '../core/types';
import { parseEnum } from '../core/validate';
import { expectPositionals, JSON_OPTION, parseCommand } from './args';
import { heardSoFar, listen } from './listen';
import { renderTicket } from './show';

// docket claim <id>... [--force] [--timeout <minutes>]
// Takes the tickets and prints those new to the caller. For an agent it then stays open and listens on them
// (listen.ts): run under a monitor, each print is an event.
export async function claim(args: string[]): Promise<string | void> {
  const { values, positionals } = parseCommand(args, {
    force: { type: 'boolean' },
    timeout: { type: 'string' },
    ...JSON_OPTION,
  });
  expectPositionals('claim', positionals, 1, Infinity);
  const timeoutMs = values.timeout === undefined ? Infinity : parseMinutes(values.timeout) * 60_000;
  const store = openStore();
  const live = readLiveSessions();
  const caller = readCaller(live);
  const ids = [...new Set(positionals.map((ref) => getTicket(store, ref).id))];
  const join = () => ids.filter((id) => joinTicket(store, id, caller, live, values.force ?? false));
  const print = (fresh: string[]) =>
    fresh
      .map((id) => renderTicket(store, id, live, { json: values.json ?? false, events: DEFAULT_EVENTS }))
      .join('\n\n');
  if (caller.author !== 'agent') return print(join());
  const known = ids.filter((id) => hasWorkedOn(store, id, caller.sessionId));
  const since = listeningSince(store, ids, caller.sessionId);
  const heard = await heardSoFar(store, known, caller.sessionId);
  const tickets = print(join());
  if (tickets) process.stdout.write(`${tickets}\n`);
  return listen(store, ids, caller, { since, heard, timeoutMs });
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

function parseMinutes(value: string): number {
  const minutes = Number(value);
  if (Number.isFinite(minutes) && minutes > 0) return minutes;
  throw new DocketError('invalid', `--timeout expects a number of minutes, got "${value}"`);
}
