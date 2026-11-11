import { parseArgs } from 'node:util';
import { readCaller } from '../core/context';
import { openStore } from '../core/db';
import { DocketError } from '../core/errors';
import { deleteTicket, getTicket, setStatus, updateTicket, type TicketPatch } from '../core/tickets';
import { PRIORITIES, TICKET_STATUSES, TICKET_TYPES } from '../core/types';
import { parseEnum } from '../core/validate';
import { arg, BODY_OPTIONS, expectPositionals, readBody } from './args';

// docket edit <id> [--title] [--body|--body-file] [-t] [-p] [--tag]... [--branch] [--pr]
export async function edit(args: string[]): Promise<string> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      title: { type: 'string' },
      type: { type: 'string', short: 't' },
      priority: { type: 'string', short: 'p' },
      tag: { type: 'string', multiple: true },
      branch: { type: 'string' },
      pr: { type: 'string' },
      ...BODY_OPTIONS,
    },
  });
  expectPositionals('edit', positionals, 1, 1);
  const patch: TicketPatch = {
    title: values.title,
    body: await readBody(values),
    type: values.type === undefined ? undefined : parseEnum(values.type, TICKET_TYPES, 'type'),
    priority: values.priority === undefined ? undefined : parseEnum(values.priority, PRIORITIES, 'priority'),
    tags: values.tag,
    branch: values.branch,
    prUrl: values.pr,
  };
  const changed = Object.entries(patch).filter(([, value]) => value !== undefined);
  if (!changed.length) throw new DocketError('invalid', 'Nothing to edit, see "docket help edit"');
  const ticket = updateTicket(openStore(), arg(positionals, 0), patch, readCaller());
  return `Updated ${ticket.id}: ${changed.map(([field]) => field).join(', ')}`;
}

// docket status <id> <status> [--note <text>]
export function status(args: string[]): string {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { note: { type: 'string' } },
  });
  expectPositionals('status', positionals, 2, 2);
  const target = parseEnum(arg(positionals, 1), TICKET_STATUSES, 'status');
  const store = openStore();
  const before = getTicket(store, arg(positionals, 0));
  const after = setStatus(store, before.id, target, readCaller(), values.note);
  if (before.status === after.status) return `${after.id} is already ${after.status}`;
  return `${after.id}: ${before.status} → ${after.status}`;
}

// docket rm <id> --yes
export function rm(args: string[]): string {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { yes: { type: 'boolean' } } });
  expectPositionals('rm', positionals, 1, 1);
  if (!values.yes) throw new DocketError('invalid', 'Deleting is permanent: add --yes to confirm');
  const store = openStore();
  const ticket = getTicket(store, arg(positionals, 0));
  deleteTicket(store, ticket.id);
  return `Deleted ${ticket.id}`;
}
