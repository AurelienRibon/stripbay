import { parseArgs } from 'node:util';
import { inferApp, resolveApp } from '../core/apps';
import { openStore } from '../core/db';
import { readLiveSessions } from '../core/live';
import { listTickets } from '../core/tickets';
import { TICKET_STATUSES, TICKET_TYPES } from '../core/types';
import { parseEnum } from '../core/validate';
import { expectPositionals, JSON_OPTION } from './args';
import { formatTicketList, toJson } from './format';

// docket list [app] [-t type] [-s status,...] [--tag t] [--search q] [--all]
export function list(args: string[]): string {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      type: { type: 'string', short: 't' },
      status: { type: 'string', short: 's' },
      tag: { type: 'string' },
      search: { type: 'string' },
      all: { type: 'boolean' },
      ...JSON_OPTION,
    },
  });
  expectPositionals('list', positionals, 0, 1);
  const store = openStore();
  const [ref] = positionals;
  const app = ref ? resolveApp(store, ref, process.cwd()) : inferApp(store, process.cwd());
  const tickets = listTickets(
    store,
    {
      app: app?.key,
      statuses: values.status?.split(',').map((status) => parseEnum(status, TICKET_STATUSES, 'status')),
      type: values.type === undefined ? undefined : parseEnum(values.type, TICKET_TYPES, 'type'),
      tag: values.tag,
      search: values.search,
      openOnly: !values.all,
    },
    readLiveSessions(),
  );
  return values.json ? toJson(tickets) : formatTicketList(tickets);
}
