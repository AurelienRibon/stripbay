import type { BunRequest } from 'bun';
import { askConclusion, conclusionsToWrite, type Concluder, type ConclusionToWrite } from '../core/conclude';
import { isConclusionAsked, saveConclusion, tidyConclusion } from '../core/conclusions';
import { nowIso } from '../core/db';
import { StripbayError } from '../core/errors';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import { getTicketDetail } from '../core/tickets';
import type { JournalKind } from '../core/types';
import { requireClaudeLogin, startWaiting } from './claude-login';
import { guarded, json, type ServerContext } from './http';

export const CONCLUDE_EVERY_MS = 15_000;
// The owner closing a batch of tickets does not start as many models at once.
const AT_ONCE = 2;

// The conclusions of the closed tickets (core/conclusions.ts), served: the owner asks for the one of a ticket closed
// before Stripbay wrote them, or for another try, from the top of the ticket.
export function conclusionRoutes(ctx: ServerContext) {
  return {
    '/api/tickets/:id/conclusion': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/conclusion'>) => {
        if (!ctx.concluder) throw new StripbayError('invalid', 'This server runs no model to write conclusions');
        await requireClaudeLogin(ctx);
        askConclusion(ctx.store, req.params.id);
        return json(getTicketDetail(ctx.store, req.params.id, ctx.live()));
      }),
    },
  };
}

// The server writes the conclusions that are due (core/conclude.ts): at start and every few seconds, since a ticket
// comes to rest with time alone, and at once the one the owner asks for. Returns how to stop.
export function writeConclusions(ctx: ServerContext, concluder: Concluder, onRun: () => void = () => {}): () => void {
  const due = () =>
    conclusionsToWrite(ctx.store, ctx.live(), ctx.concluding).slice(0, Math.max(0, AT_ONCE - ctx.concluding.size));
  const writeDue = () => {
    void startWaiting(ctx, due, (conclusion) => concludeInBackground(ctx, concluder, conclusion));
    onRun();
  };
  writeDue();
  const unsubscribe = ctx.changes.subscribe(() => {
    if (isConclusionAsked(ctx.store)) writeDue();
  });
  const timer = setInterval(writeDue, CONCLUDE_EVERY_MS);
  return () => {
    unsubscribe();
    clearInterval(timer);
  };
}

// Writes a conclusion without making anything wait for the model. A failure leaves the ticket with the conclusion
// it had, says why at its top, where the owner asks again, and is journaled.
function concludeInBackground(ctx: ServerContext, concluder: Concluder, due: ConclusionToWrite): void {
  const { ticketId, basis, brief } = due;
  const note = (kind: JournalKind, title: string, detail = '') =>
    recordJournal(ctx.store, { source: 'conclude', kind, title, detail, ticketId });
  ctx.concluding.add(ticketId);
  Promise.resolve()
    .then(() => concluder(brief))
    .then((written) => {
      if (!written) throw new StripbayError('failed', 'The model wrote no conclusion');
      saveConclusion(ctx.store, ticketId, basis, { content: tidyConclusion(written) }, nowIso());
      note('action', `Wrote the conclusion of ${ticketId} with a model`);
    })
    .catch((error: unknown) => {
      const why = error instanceof Error ? error.message : String(error);
      saveConclusion(ctx.store, ticketId, basis, { error: why }, nowIso());
      note('problem', `Conclusion of ${ticketId} not written`, failureDetail(error));
    })
    .finally(() => {
      ctx.concluding.delete(ticketId);
      ctx.changes.notify();
    });
}
