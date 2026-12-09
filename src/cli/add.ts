import { resolveApp } from '../core/apps';
import { readCaller } from '../core/context';
import { openStore, writeTx } from '../core/db';
import { cliAgent } from '../core/cli-agent';
import { scheduleLabel, scheduleTicket } from '../core/schedule';
import { parseStartAt } from '../core/start-time';
import { createTicket } from '../core/tickets';
import { PRIORITIES, TICKET_TYPES } from '../core/types';
import { parseEnum } from '../core/validate';
import { AGENT_OPTIONS, checkAgentTimed, chosenAgent } from './agent-options';
import { arg, BODY_OPTIONS, expectPositionals, parseCommand, readBody } from './args';
import { uiUrl } from './format';

const NEW_STATUSES = ['backlog', 'todo'] as const;

// stripbay add [app] "<title>" [-t type] [-p priority] [-s backlog|todo] [--body|--body-file] [--tag t]...
//              [--start-at <time> [--model <m>] [--effort <e>]]
// A ticket scheduled from here starts with the agent set in Settings, for what --model and --effort leave out.
export async function add(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, {
    type: { type: 'string', short: 't' },
    priority: { type: 'string', short: 'p' },
    status: { type: 'string', short: 's' },
    tag: { type: 'string', multiple: true },
    'start-at': { type: 'string' },
    ...AGENT_OPTIONS,
    ...BODY_OPTIONS,
  });
  expectPositionals('add', positionals, 1, 2);
  const store = openStore();
  const app = resolveApp(store, positionals.length === 2 ? arg(positionals, 0) : undefined, process.cwd());
  const startAt = values['start-at'] === undefined ? null : parseStartAt(values['start-at']);
  checkAgentTimed(values, startAt !== null);
  const agent = chosenAgent(values, cliAgent(store.home));
  const input = {
    app: app.key,
    title: arg(positionals, positionals.length - 1),
    type: values.type === undefined ? undefined : parseEnum(values.type, TICKET_TYPES, 'type'),
    priority: values.priority === undefined ? undefined : parseEnum(values.priority, PRIORITIES, 'priority'),
    status: values.status === undefined ? undefined : parseEnum(values.status, NEW_STATUSES, 'status'),
    body: await readBody(values),
    tags: values.tag,
  };
  const caller = readCaller();
  const ticket = writeTx(store, () => {
    const created = createTicket(store, input, caller);
    if (startAt === null) return created;
    return scheduleTicket(store, created.id, { startAt, agent }, caller);
  });
  const created = `Created ${ticket.id} (${ticket.type}, ${ticket.priority}, ${ticket.status}) ${uiUrl(`/t/${ticket.id}`)}`;
  const schedule = scheduleLabel(ticket);
  return schedule ? `${created}\nIts agent starts ${schedule}` : created;
}
