import type { AgentCaller } from './context';
import { writeTx, type Store } from './db';
import { getEvent } from './events';
import { addEntry } from './journal';
import type { TicketEvent } from './types';

// A call the auto mode of Claude Code refuses to an agent becomes a request on its ticket, made by Stripbay for the
// agent: the owner allows or refuses it there. Allowed, the same call goes through when the session makes it
// again, while its ticket is open. Stripbay hears of the calls from the hooks of the sessions it launches
// (claude/hooks.ts). Each request waits for a language model to tell the owner what the call does (explain.ts).

// A tool call of a session, as Claude Code describes it to a hook.
export interface ToolCall {
  sessionId: string;
  tool: string;
  input: Record<string, unknown>;
}

export interface Denial extends ToolCall {
  reason: string; // why auto mode refused, in its own words
}

const TITLE_MAX = 120;

// Requests the denied call on the ticket its session works on. Null when there is nothing to ask: the session
// works on no open ticket, the same call already waits for the owner, or he refused it.
export function requestDenied(store: Store, denial: Denial): TicketEvent | null {
  return writeTx(store, () => {
    const worker = workerOf(store, denial.sessionId);
    const action = actionOf(denial);
    if (!worker || isAsked(store, denial, action)) return null;
    const entry = { kind: 'request' as const, title: requestTitle(denial, action), body: requestBody(denial, action) };
    const { id } = addEntry(store, worker.ticketId, entry, worker.agent);
    store.db
      .query('INSERT INTO denied_calls (event_id, session_id, tool, action, explaining) VALUES (?, ?, ?, ?, 1)')
      .run(id, denial.sessionId, denial.tool, action);
    return getEvent(store, id);
  });
}

// Whether the owner allowed this very call to the session, on a ticket still open.
export function isAllowed(store: Store, call: ToolCall): boolean {
  const row = store.db
    .query<{ found: number }, [string, string, string]>(
      `SELECT 1 AS found FROM denied_calls d JOIN events e ON e.id = d.event_id JOIN tickets t ON t.id = e.ticket_id
       WHERE d.session_id = ? AND d.tool = ? AND d.action = ? AND d.allowed = 1
         AND t.status NOT IN ('done', 'dropped')`,
    )
    .get(call.sessionId, call.tool, actionOf(call));
  return row !== null;
}

// The ticket a session works on: the one it holds, else the open one it was last seen on.
function workerOf(store: Store, sessionId: string): { ticketId: string; agent: AgentCaller } | null {
  const row = store.db
    .query<{ ticket_id: string; cwd: string; branch: string | null; name: string | null }, [string]>(
      `SELECT s.ticket_id, s.cwd, s.branch, s.name FROM sessions s JOIN tickets t ON t.id = s.ticket_id
       WHERE s.session_id = ? AND t.status NOT IN ('done', 'dropped')
       ORDER BY (t.claimed_session IS s.session_id) DESC, s.last_seen_at DESC, s.rowid DESC LIMIT 1`,
    )
    .get(sessionId);
  if (!row) return null;
  const agent: AgentCaller = { author: 'agent', sessionId, cwd: row.cwd, branch: row.branch, name: row.name };
  return { ticketId: row.ticket_id, agent };
}

// The same call of the session already waits for the owner, or he refused it: he is not asked again.
function isAsked(store: Store, call: ToolCall, action: string): boolean {
  const row = store.db
    .query<{ found: number }, [string, string, string]>(
      `SELECT 1 AS found FROM denied_calls d JOIN events e ON e.id = d.event_id
       WHERE d.session_id = ? AND d.tool = ? AND d.action = ? AND (e.handled_at IS NULL OR d.allowed = 0)`,
    )
    .get(call.sessionId, call.tool, action);
  return row !== null;
}

// What tells a call apart from another of the same tool. Bash: its command alone, the description the model
// writes with it changes from one attempt to the next. Any other tool: its whole input.
function actionOf(call: ToolCall): string {
  const { command } = call.input;
  return call.tool === 'Bash' && typeof command === 'string' ? command : stableJson(call.input);
}

function requestTitle(call: ToolCall, action: string): string {
  if (call.tool !== 'Bash') return `Allow a ${call.tool} call`;
  const line = action.trim().split('\n')[0] ?? '';
  return `Allow the command: ${line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX)}…` : line}`;
}

function requestBody(denial: Denial, action: string): string {
  const call = denial.tool === 'Bash' ? fenced(action, 'sh') : fenced(JSON.stringify(denial.input, null, 2), 'json');
  return `The auto mode of Claude Code refused it: ${denial.reason || 'no reason given'}\n\n${call}`;
}

// A markdown code block, its fence longer than any run of backticks in the text.
function fenced(text: string, language: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}${language}\n${text}\n${fence}`;
}

// JSON with the keys of each object sorted: the same input reads the same whatever their order.
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b)))
      : inner,
  );
}
