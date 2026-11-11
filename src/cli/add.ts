import { parseArgs } from 'node:util';
import { resolveApp } from '../core/apps';
import { readCaller } from '../core/context';
import { openStore } from '../core/db';
import { createTicket } from '../core/tickets';
import { PRIORITIES, TICKET_TYPES } from '../core/types';
import { parseEnum } from '../core/validate';
import { arg, BODY_OPTIONS, expectPositionals, readBody } from './args';
import { uiUrl } from './format';

const NEW_STATUSES = ['backlog', 'todo'] as const;

// docket add [app] "<title>" [-t type] [-p priority] [-s backlog|todo] [--body|--body-file] [--tag t]...
export async function add(args: string[]): Promise<string> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      type: { type: 'string', short: 't' },
      priority: { type: 'string', short: 'p' },
      status: { type: 'string', short: 's' },
      tag: { type: 'string', multiple: true },
      ...BODY_OPTIONS,
    },
  });
  expectPositionals('add', positionals, 1, 2);
  const store = openStore();
  const app = resolveApp(store, positionals.length === 2 ? arg(positionals, 0) : undefined, process.cwd());
  const ticket = createTicket(
    store,
    {
      app: app.key,
      title: arg(positionals, positionals.length - 1),
      type: values.type === undefined ? undefined : parseEnum(values.type, TICKET_TYPES, 'type'),
      priority: values.priority === undefined ? undefined : parseEnum(values.priority, PRIORITIES, 'priority'),
      status: values.status === undefined ? undefined : parseEnum(values.status, NEW_STATUSES, 'status'),
      body: await readBody(values),
      tags: values.tag,
    },
    readCaller(),
  );
  return `Created ${ticket.id} (${ticket.type}, ${ticket.priority}, ${ticket.status}) ${uiUrl(`/t/${ticket.id}`)}`;
}
