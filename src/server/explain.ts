import { recentConversation } from '../core/conversation';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import { pendingExplanations, setExplanation, type PendingExplanation } from '../core/explain';
import type { JournalKind } from '../core/types';
import { startWaiting } from './claude-login';
import type { ServerContext } from './http';

// The last messages of its session the model reads with a denied call: enough to tell why the agent makes it.
const RECENT_MESSAGES = 12;

// Every call auto mode refused gets told to the owner by a language model (core/explain.ts): the server
// explains what waits, at start (a restart cut the model short) and after each change. Returns how to stop.
export function explainDeniedCalls(ctx: ServerContext): () => void {
  const waiting = () => pendingExplanations(ctx.store).filter(({ eventId }) => !ctx.explaining.has(eventId));
  const explainWaiting = () => void startWaiting(ctx, waiting, (pending) => explainInBackground(ctx, pending));
  explainWaiting();
  return ctx.changes.subscribe(explainWaiting);
}

// Explains a denied call without making anything wait for the model. A failure leaves the request as Stripbay
// wrote it, and is journaled. Without an explainer, the request stays as written too.
function explainInBackground(ctx: ServerContext, pending: PendingExplanation): void {
  const { eventId, sessionId, ...call } = pending;
  const note = (kind: JournalKind, title: string, detail = '') =>
    recordJournal(ctx.store, { source: 'explain', kind, title, detail, ticketId: call.ticket.id });
  ctx.explaining.add(eventId);
  Promise.resolve()
    .then(() => ctx.explainer?.({ ...call, recent: recentConversation(sessionId, RECENT_MESSAGES) }) ?? null)
    .catch((error: unknown) => {
      note('problem', `Call refused on ${call.ticket.id} not explained, left as written`, failureDetail(error));
      return null;
    })
    .then((explanation) => {
      setExplanation(ctx.store, eventId, explanation);
      if (explanation) note('action', `Explained a call refused on ${call.ticket.id} with a model`);
    })
    .finally(() => {
      ctx.explaining.delete(eventId);
      ctx.changes.notify();
    });
}
