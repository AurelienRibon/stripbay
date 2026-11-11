import { parseArgs } from 'node:util';
import { resolveApp } from '../core/apps';
import { claimNext, claimTicket, findNext } from '../core/claim';
import { readCaller } from '../core/context';
import { openStore } from '../core/db';
import { readLiveSessions } from '../core/live';
import { TICKET_TYPES } from '../core/types';
import { parseEnum } from '../core/validate';
import { arg, expectPositionals, JSON_OPTION } from './args';
import { DEFAULT_EVENTS, renderTicket } from './show';

// docket claim <id> [--force]
export function claim(args: string[]): string {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { force: { type: 'boolean' }, ...JSON_OPTION },
  });
  expectPositionals('claim', positionals, 1, 1);
  const store = openStore();
  const live = readLiveSessions();
  const ticket = claimTicket(store, arg(positionals, 0), readCaller(live), live, values.force ?? false);
  return renderTicket(store, ticket.id, live, { json: values.json ?? false, events: DEFAULT_EVENTS });
}

// docket next [app] [-t type] [--claim]
export function next(args: string[]): string {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { type: { type: 'string', short: 't' }, claim: { type: 'boolean' }, ...JSON_OPTION },
  });
  expectPositionals('next', positionals, 0, 1);
  const store = openStore();
  const app = resolveApp(store, positionals[0], process.cwd());
  const type = values.type === undefined ? undefined : parseEnum(values.type, TICKET_TYPES, 'type');
  const live = readLiveSessions();
  const ticket = values.claim
    ? claimNext(store, app.key, type, readCaller(live), live)
    : findNext(store, app.key, type);
  if (!ticket) return values.json ? 'null' : `No todo ticket left in ${app.key}.`;
  return renderTicket(store, ticket.id, live, { json: values.json ?? false, events: DEFAULT_EVENTS });
}
