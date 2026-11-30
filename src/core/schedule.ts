import { join } from 'node:path';
import { envFileValue, setEnvFileValue } from './config';
import type { Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { DocketError } from './errors';
import { insertEvent } from './events';
import { dropSchedule } from './pending-agent';
import { formatStartAt } from './start-time';
import { changeStatus, getTicket } from './tickets';
import {
  AGENT_EFFORTS,
  AGENT_MODEL_NAMES,
  AGENT_MODELS,
  type AgentLaunch,
  type Ticket,
  type TicketSchedule,
} from './types';

// A ticket may start at a set time: Docket launches its agent then, by itself, as the owner would from the ticket
// (server/agents.ts). It is to do until then, and `docket next` leaves it. One that leaves todo before its time
// loses its schedule (tickets.ts): taken, waiting for the owner or closed, it has nothing left to start.

// Schedules the ticket, or moves its schedule: a ticket of the backlog becomes to do.
export function scheduleTicket(store: Store, ref: string, schedule: TicketSchedule, caller: Caller): Ticket {
  return writeTx(store, () => {
    const ticket = getTicket(store, ref);
    checkSchedulable(ticket, schedule.startAt);
    const at = nowIso();
    if (ticket.status === 'backlog') changeStatus(store, ticket, 'todo', caller, at);
    const agent = JSON.stringify({ model: schedule.agent.model, effort: schedule.agent.effort });
    store.db
      .query('UPDATE tickets SET start_at = ?, pending_agent = ? WHERE id = ?')
      .run(schedule.startAt, agent, ticket.id);
    insertEvent(store, ticket.id, { kind: 'system', title: scheduledTitle(schedule) }, caller, at);
    return getTicket(store, ticket.id);
  });
}

// Nothing to do for a ticket that is not scheduled.
export function unscheduleTicket(store: Store, ref: string, caller: Caller): Ticket {
  return writeTx(store, () => {
    const { id } = getTicket(store, ref);
    dropSchedule(store, id, caller, nowIso());
    return getTicket(store, id);
  });
}

// "2026-11-28 09:00 Europe/Paris, Opus 5.5 at xhigh effort": when the scheduled ticket starts, and with what.
export function scheduleLabel(ticket: Pick<Ticket, 'startAt' | 'pendingAgent'>): string | null {
  if (!ticket.startAt || !ticket.pendingAgent) return null;
  const { model, effort } = ticket.pendingAgent;
  return `${formatStartAt(ticket.startAt)}, ${AGENT_MODEL_NAMES[model]} at ${effort} effort`;
}

// The agent a ticket scheduled without one chosen starts with: the one set in Settings, kept in <home>/.env with
// the other settings.
export function scheduledAgent(home: string): AgentLaunch {
  const model = AGENT_MODELS.find((known) => known === envFileValue(envFile(home), MODEL));
  const effort = AGENT_EFFORTS.find((known) => known === envFileValue(envFile(home), EFFORT));
  return { model: model ?? DEFAULT_AGENT.model, effort: effort ?? DEFAULT_AGENT.effort };
}

export function setScheduledAgent(home: string, agent: AgentLaunch): AgentLaunch {
  setEnvFileValue(envFile(home), MODEL, agent.model);
  setEnvFileValue(envFile(home), EFFORT, agent.effort);
  return scheduledAgent(home);
}

const DEFAULT_AGENT: AgentLaunch = { model: 'claude-opus-5-5', effort: 'xhigh' };
const MODEL = 'SCHEDULED_AGENT_MODEL';
const EFFORT = 'SCHEDULED_AGENT_EFFORT';

// A ticket still to do, at a time to come.
function checkSchedulable(ticket: Ticket, startAt: string): void {
  if (ticket.status !== 'todo' && ticket.status !== 'backlog') {
    throw new DocketError(
      'conflict',
      `${ticket.id} is in ${ticket.status}: only a ticket still to do starts at a set time`,
    );
  }
  if (Date.parse(startAt) <= Date.now()) throw new DocketError('invalid', `${formatStartAt(startAt)} is past`);
}

function scheduledTitle({ startAt, agent }: TicketSchedule): string {
  return `Agent scheduled for ${formatStartAt(startAt)}: ${AGENT_MODEL_NAMES[agent.model]}, ${agent.effort} effort`;
}

function envFile(home: string): string {
  return join(home, '.env');
}
