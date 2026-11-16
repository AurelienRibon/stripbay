import { DOCKET } from './context';
import { nowIso, writeTx, type Store } from './db';
import { insertEvent } from './events';
import { AGENT_EFFORTS, AGENT_MODELS, type AgentLaunch } from './types';
import { isRecord } from './validate';

// The agent chosen with a new ticket starts once the language model has rewritten it: on the ticket as it reads
// then, its branch named from the rewrite. The choice stays on the ticket until an agent is launched on it.

export interface DueAgent {
  ticketId: string;
  agent: AgentLaunch;
}

// The agents to launch now: their ticket is rewritten. Oldest ticket first.
export function dueAgents(store: Store): DueAgent[] {
  const rows = store.db
    .query<{ id: string; pending_agent: string }, []>(
      `SELECT id, pending_agent FROM tickets WHERE pending_agent IS NOT NULL AND pending_rewrite IS NULL
       ORDER BY created_at, seq`,
    )
    .all();
  return rows.flatMap((row) => {
    const agent = parsePendingAgent(row.pending_agent);
    return agent ? [{ ticketId: row.id, agent }] : [];
  });
}

// An agent was launched on the ticket, the one chosen or another: nothing waits anymore.
export function clearPendingAgent(store: Store, ticketId: string): void {
  store.db.query('UPDATE tickets SET pending_agent = NULL WHERE id = ?').run(ticketId);
}

// The launch failed: the ticket stays to do, and its timeline says why.
export function failPendingAgent(store: Store, ticketId: string, reason: string): void {
  writeTx(store, () => {
    const { changes } = store.db
      .query('UPDATE tickets SET pending_agent = NULL WHERE id = ? AND pending_agent IS NOT NULL')
      .run(ticketId);
    if (changes) insertEvent(store, ticketId, { kind: 'system', title: NOT_LAUNCHED, body: reason }, DOCKET, nowIso());
  });
}

// Null for a model or an effort this version no longer offers: no agent is launched then.
export function parsePendingAgent(json: string | null): AgentLaunch | null {
  const value: unknown = json === null ? null : JSON.parse(json);
  if (!isRecord(value)) return null;
  const model = AGENT_MODELS.find((known) => known === value.model);
  const effort = AGENT_EFFORTS.find((known) => known === value.effort);
  return model && effort ? { model, effort } : null;
}

const NOT_LAUNCHED = 'Agent chosen with the ticket not launched';
