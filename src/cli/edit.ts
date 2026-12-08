import { checkNotHeld } from '../core/claim';
import { actsForOwner, readCaller, type Caller } from '../core/context';
import { openStore, type Store } from '../core/db';
import { StripbayError } from '../core/errors';
import { readLiveSessions } from '../core/live';
import { moveTicket } from '../core/move';
import { scheduledAgent, scheduleLabel, scheduleTicket, unscheduleTicket } from '../core/schedule';
import { parseStartAt } from '../core/start-time';
import { deleteTicket, getTicket, setStatus, updateTicket } from '../core/tickets';
import {
  PRIORITIES,
  TICKET_STATUSES,
  TICKET_TYPES,
  type Ticket,
  type TicketPatch,
  type TicketStatus,
} from '../core/types';
import { parseEnum } from '../core/validate';
import { setWaiting, stopWaiting } from '../core/waiting';
import { arg, BODY_OPTIONS, expectPositionals, parseCommand, readBody } from './args';

// stripbay edit <id> [--title] [--body|--body-file] [-t] [-p] [--tag]... [--branch] [--start-at <time>|none]
//   [--waiting "<reason>"|none]
export async function edit(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, {
    title: { type: 'string' },
    type: { type: 'string', short: 't' },
    priority: { type: 'string', short: 'p' },
    tag: { type: 'string', multiple: true },
    branch: { type: 'string' },
    'start-at': { type: 'string' },
    waiting: { type: 'string' },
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
  const { 'start-at': startAt, waiting } = values;
  const fields = [
    ...changed.map(([field]) => field),
    ...(startAt === undefined ? [] : ['start-at']),
    ...(waiting === undefined ? [] : ['waiting']),
  ];
  if (!fields.length) throw new StripbayError('invalid', 'Nothing to edit, see "stripbay help edit"');
  const store = openStore();
  const caller = readCaller();
  const ticket = getTicket(store, arg(positionals, 0));
  if (changed.length) updateTicket(store, ticket.id, patch, caller);
  const lines = [`Updated ${ticket.id}: ${fields.join(', ')}`];
  if (startAt !== undefined) lines.push(reschedule(store, ticket, startAt, caller));
  if (waiting !== undefined) lines.push(setAside(store, ticket, waiting, caller));
  return lines.join('\n');
}

// A new time keeps the agent of the schedule, a ticket not scheduled yet takes the one set in Settings. "none", or
// nothing, removes the schedule.
function reschedule(store: Store, ticket: Ticket, startAt: string, caller: Caller): string {
  if (!startAt.trim() || startAt.trim().toLowerCase() === 'none') {
    unscheduleTicket(store, ticket.id, caller);
    return `${ticket.id} starts no agent by itself anymore`;
  }
  const agent = ticket.pendingAgent ?? scheduledAgent(store.home);
  const scheduled = scheduleTicket(store, ticket.id, { startAt: parseStartAt(startAt), agent }, caller);
  return `Its agent starts ${scheduleLabel(scheduled)}`;
}

// A reason sets the ticket aside as waiting on someone else, or changes what it waits for. "none", or nothing,
// has it call for the owner again.
function setAside(store: Store, ticket: Ticket, reason: string, caller: Caller): string {
  if (!reason.trim() || reason.trim().toLowerCase() === 'none') {
    stopWaiting(store, ticket.id, caller);
    return `${ticket.id} does not wait anymore: it calls for the owner again`;
  }
  const { waiting } = setWaiting(store, ticket.id, reason, caller);
  return `${ticket.id} waits on someone else: ${waiting?.reason}`;
}

// stripbay status <id> <status> [--note <text>]
export function status(args: string[]): string {
  const { values, positionals } = parseCommand(args, { note: { type: 'string' } });
  expectPositionals('status', positionals, 2, 2);
  const target = parseEnum(arg(positionals, 1), TICKET_STATUSES, 'status');
  checkNotApproving(target);
  const store = openStore();
  const live = readLiveSessions();
  const caller = readCaller(live);
  const before = getTicket(store, arg(positionals, 0));
  checkNotHeld(store, before.id, caller, live);
  const after = setStatus(store, before.id, target, caller, values.note);
  if (before.status === after.status) return `${after.id} is already ${after.status}`;
  return `${after.id}: ${before.status} → ${after.status}`;
}

// stripbay move <id> <app>
export function move(args: string[]): string {
  const { positionals } = parseCommand(args, {});
  expectPositionals('move', positionals, 2, 2);
  const store = openStore();
  const from = getTicket(store, arg(positionals, 0)).id;
  const moved = moveTicket(store, from, arg(positionals, 1), readCaller());
  return `Moved ${from} to ${moved.app}: it is ${moved.id} now`;
}

// stripbay rm <id> --yes
export function rm(args: string[]): string {
  const { values, positionals } = parseCommand(args, { yes: { type: 'boolean' } });
  expectPositionals('rm', positionals, 1, 1);
  if (!values.yes) throw new StripbayError('invalid', 'Deleting is permanent: add --yes to confirm');
  const store = openStore();
  const ticket = getTicket(store, arg(positionals, 0));
  deleteTicket(store, ticket.id, readCaller());
  return `Deleted ${ticket.id}`;
}

// Approving a ticket has Stripbay merge its pull requests: the owner does it himself, from the ticket. The agent of
// the chat writes in his name, and reads what anyone wrote on the tickets: it may not.
function checkNotApproving(target: TicketStatus): void {
  if (target === 'done' && actsForOwner()) {
    throw new StripbayError('invalid', 'Only the owner approves a ticket, from its page: tell him it is ready');
  }
}
