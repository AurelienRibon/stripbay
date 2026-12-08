import { z } from 'zod';
import type { Store } from './db';
import type { CallExplanation, ConversationEntry } from './types';

// What a call auto mode refused does, told to the owner by a language model before he allows it: a command of
// several lines says little by itself. The model reads the request Stripbay made of the call and the last messages
// of the session, the agent writes nothing more for it. The server explains what waits (server/explain.ts), and
// the request reads as Stripbay wrote it until then, and for good when no model answers.

// What the model reads.
export interface CallBrief {
  ticket: { id: string; title: string }; // what the agent works on
  tool: string;
  request: string; // the body of the request: why auto mode refused, and the call in full
  recent: ConversationEntry[]; // the end of the session's conversation, oldest first: what led to the call
}

// A denied call waiting for its explanation.
export interface PendingExplanation extends Omit<CallBrief, 'recent'> {
  eventId: number; // the request
  sessionId: string;
}

// Asks a language model for the explanation. Null when it has none to give.
export type CallExplainer = (brief: CallBrief) => Promise<CallExplanation | null>;

export const EXPLANATION = z.object({
  summary: z.string(),
  purpose: z.string(),
  risk: z.string(),
  steps: z.array(z.object({ code: z.string(), does: z.string() })),
}) satisfies z.ZodType<CallExplanation>;

// The denied calls waiting for their explanation, oldest first.
export function pendingExplanations(store: Store): PendingExplanation[] {
  const rows = store.db
    .query<PendingRow, []>(
      `SELECT d.event_id, d.session_id, d.tool, e.body, t.id AS ticket_id, t.title
       FROM denied_calls d JOIN events e ON e.id = d.event_id JOIN tickets t ON t.id = e.ticket_id
       WHERE d.explaining = 1 ORDER BY d.event_id`,
    )
    .all();
  return rows.map((row) => ({
    eventId: row.event_id,
    sessionId: row.session_id,
    ticket: { id: row.ticket_id, title: row.title },
    tool: row.tool,
    request: row.body,
  }));
}

// The explanation is over: kept when the model gave one, and the call waits for none anymore either way.
export function setExplanation(store: Store, eventId: number, explanation: CallExplanation | null): void {
  const kept = explanation && explanation.summary.trim() ? JSON.stringify(explanation) : null;
  store.db.query('UPDATE denied_calls SET explanation = ?, explaining = 0 WHERE event_id = ?').run(kept, eventId);
}

// The explanation as stored. Null without one.
export function parseExplanation(json: string | null): CallExplanation | null {
  if (json === null) return null;
  const parsed = EXPLANATION.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : null;
}

interface PendingRow {
  event_id: number;
  session_id: string;
  tool: string;
  body: string;
  ticket_id: string;
  title: string;
}
