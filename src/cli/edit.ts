import { checkNotHeld } from '../core/claim';
import { readCaller } from '../core/context';
import { openStore } from '../core/db';
import { DocketError } from '../core/errors';
import { readLiveSessions } from '../core/live';
import { moveTickets } from '../core/move';
import { deleteTicket, getTicket, setStatus, updateTicket } from '../core/tickets';
import { PRIORITIES, TICKET_STATUSES, TICKET_TYPES, type TicketPatch } from '../core/types';
import { parseEnum } from '../core/validate';
import { arg, BODY_OPTIONS, expectPositionals, parseCommand, readBody } from './args';

// docket edit <id> [--title] [--body|--body-file] [-t] [-p] [--tag]... [--branch]
export async function edit(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, {
    title: { type: 'string' },
    type: { type: 'string', short: 't' },
    priority: { type: 'string', short: 'p' },
    tag: { type: 'string', multiple: true },
    branch: { type: 'string' },
    ...BODY_OPTIONS,
  });
  expectPositionals('edit', positionals, 1, 1);
  const patch: TicketPatch = {
    title: values.title,
    body: await readBody(values),
    type: values.type === undefined ? undefined : parseEnum(values.type, TICKET_TYPES, 'type'),
    priority: values.priority === undefined ? undefined : parseEnum(values.priority, PRIORITIES, 'priority'),
    tags: values.tag,
    branch: values.branch,
  };
  const changed = Object.entries(patch).filter(([, value]) => value !== undefined);
  if (!changed.length) throw new DocketError('invalid', 'Nothing to edit, see "docket help edit"');
  const ticket = updateTicket(openStore(), arg(positionals, 0), patch, readCaller());
  return `Updated ${ticket.id}: ${changed.map(([field]) => field).join(', ')}`;
}

// docket status <id> <status> [--note <text>] [--force]
export function status(args: string[]): string {
  const { values, positionals } = parseCommand(args, { note: { type: 'string' }, force: { type: 'boolean' } });
  expectPositionals('status', positionals, 2, 2);
  const target = parseEnum(arg(positionals, 1), TICKET_STATUSES, 'status');
  const store = openStore();
  const live = readLiveSessions();
  const caller = readCaller(live);
  const before = getTicket(store, arg(positionals, 0));
  checkNotHeld(store, before.id, caller, live, values.force ?? false);
  const after = setStatus(store, before.id, target, caller, values.note);
  if (before.status === after.status) return `${after.id} is already ${after.status}`;
  return `${after.id}: ${before.status} → ${after.status}`;
}

// docket move <app> <id>... [--force]
export function move(args: string[]): string {
  const { values, positionals } = parseCommand(args, { force: { type: 'boolean' } });
  expectPositionals('move', positionals, 2, Infinity);
  const store = openStore();
  const live = readLiveSessions();
  const caller = readCaller(live);
  const refs = positionals.slice(1);
  for (const ref of refs) checkNotHeld(store, ref, caller, live, values.force ?? false);
  const moves = moveTickets(store, arg(positionals, 0), refs, caller);
  return moves.map((moved) => `Moved ${moved.from} → ${moved.to}`).join('\n');
}

// docket rm <id> --yes
export function rm(args: string[]): string {
  const { values, positionals } = parseCommand(args, { yes: { type: 'boolean' } });
  expectPositionals('rm', positionals, 1, 1);
  if (!values.yes) throw new DocketError('invalid', 'Deleting is permanent: add --yes to confirm');
  const store = openStore();
  const ticket = getTicket(store, arg(positionals, 0));
  deleteTicket(store, ticket.id);
  return `Deleted ${ticket.id}`;
}
