import { openStore, type Store } from '../core/db';
import { StripbayError } from '../core/errors';
import { readLiveSessions, type LiveMap } from '../core/live';
import { DEFAULT_EVENTS, formatTicketDetail } from '../core/ticket-text';
import { getTicketDetail } from '../core/tickets';
import { arg, expectPositionals, JSON_OPTION, parseCommand } from './args';
import { toJson } from './format';

// stripbay show <id> [--events N|all]
export function show(args: string[]): string {
  const { values, positionals } = parseCommand(args, { events: { type: 'string' }, ...JSON_OPTION });
  expectPositionals('show', positionals, 1, 1);
  const store = openStore();
  return renderTicket(store, arg(positionals, 0), readLiveSessions(), {
    json: values.json ?? false,
    events: parseEventLimit(values.events),
  });
}

// The `show` output, also printed by `claim` and `next` so an agent gets the ticket in one call.
export function renderTicket(
  store: Store,
  id: string,
  live: LiveMap,
  options: { json: boolean; events: number | 'all' },
): string {
  const detail = getTicketDetail(store, id, live);
  return options.json ? toJson(detail) : formatTicketDetail(detail, store.home, options.events);
}

function parseEventLimit(value: string | undefined): number | 'all' {
  if (value === undefined) return DEFAULT_EVENTS;
  if (value === 'all') return 'all';
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 0) throw new StripbayError('invalid', '--events expects a number or "all"');
  return limit;
}
