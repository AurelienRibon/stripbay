import { STRIPBAY, type Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { insertEvent } from './events';
import { AGENT_EFFORTS, AGENT_MODELS, type AgentLaunch } from './types';
import { isRecord } from './validate';

// The agent Stripbay launches on a ticket by itself. The one chosen with a new ticket starts once the language model
// has rewritten it: on the ticket as it reads then, its branch named from the rewrite. The one of a scheduled ticket
// starts at its time (schedule.ts). The choice stays on the ticket until an agent is launched on it.

export interface DueAgent {
  ticketId: string;
  agent: AgentLaunch;
  startAt: string | null; // the time it was scheduled for, null for the agent chosen with a new ticket
}

// The agents to launch now: their ticket is rewritten, and its time has come. Oldest ticket first.
export function dueAgents(store: Store, now: string = nowIso()): DueAgent[] {
  const rows = store.db
    .query<{ id: string; pending_agent: string; start_at: string | null }, [string]>(
      `SELECT id, pending_agent, start_at FROM tickets
       WHERE pending_agent IS NOT NULL AND pending_rewrite IS NULL AND (start_at IS NULL OR start_at <= ?)
       ORDER BY created_at, seq`,
    )
    .all(now);
  return rows.flatMap((row) => {
    const agent = parsePendingAgent(row.pending_agent);
    return agent ? [{ ticketId: row.id, agent, startAt: row.start_at }] : [];
  });
}

// The next time a scheduled agent starts, after `now`. Null when none waits.
export function nextStartAt(store: Store, now: string = nowIso()): string | null {
  return (
    store.db
      .query<{ at: string | null }, [string]>(
        'SELECT min(start_at) AS at FROM tickets WHERE pending_agent IS NOT NULL AND start_at > ?',
      )
      .get(now)?.at ?? null
  );
}

// An agent was launched on the ticket, the one chosen or another: nothing waits anymore.
export function clearPendingAgent(store: Store, ticketId: string): void {
  store.db.query('UPDATE tickets SET pending_agent = NULL, start_at = NULL WHERE id = ?').run(ticketId);
}

// The launch failed: the ticket stays to do, and its timeline says why.
export function failPendingAgent(store: Store, ticketId: string, reason: string): void {
  writeTx(store, () => {
    const row = store.db
      .query<{ start_at: string | null }, [string]>(
        'SELECT start_at FROM tickets WHERE id = ? AND pending_agent IS NOT NULL',
      )
      .get(ticketId);
    if (!row) return;
    clearPendingAgent(store, ticketId);
    const title = row.start_at === null ? NOT_LAUNCHED : NOT_STARTED;
    insertEvent(store, ticketId, { kind: 'system', title, body: reason }, STRIPBAY, nowIso());
  });
}

// A ticket that leaves todo before its time loses its schedule: it is taken, waits for the owner or is closed.
// Runs inside the caller's transaction.
export function dropSchedule(store: Store, ticketId: string, caller: Caller, at: string): void {
  const { changes } = store.db
    .query('UPDATE tickets SET pending_agent = NULL, start_at = NULL WHERE id = ? AND start_at IS NOT NULL')
    .run(ticketId);
  if (changes) insertEvent(store, ticketId, { kind: 'system', title: SCHEDULE_REMOVED }, caller, at);
}

// Null for a model or an effort this version no longer offers: no agent is launched then.
export function parsePendingAgent(json: string | null): AgentLaunch | null {
  const value: unknown = json === null ? null : JSON.parse(json);
  if (!isRecord(value)) return null;
  const model = AGENT_MODELS.find((known) => known === value.model);
  const effort = AGENT_EFFORTS.find((known) => known === value.effort);
  return model && effort ? { model, effort } : null;
}

export const SCHEDULE_REMOVED = 'Schedule removed';
const NOT_LAUNCHED = 'Agent chosen with the ticket not launched';
const NOT_STARTED = 'Agent not launched by its schedule';
