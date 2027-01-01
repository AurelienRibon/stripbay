import type { BunRequest } from 'bun';
import {
  askAgain,
  askAside,
  followUpAside,
  pendingAsides,
  setAsideAnswer,
  setAsideError,
  type AsideAnswerer,
  type PendingAside,
} from '../core/asides';
import { StripbayError } from '../core/errors';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import { requireClaudeLogin, startWaiting } from './claude-login';
import { guarded, json, numericId, type ServerContext } from './http';
import { parseNewAside } from './input';

// The side questions of the owner to the agents of his tickets (core/asides.ts), served: he asks from the page of a
// ticket, and the answer joins the timeline when it comes.
export function asideRoutes(ctx: ServerContext) {
  const requireAnswerer = async () => {
    if (!ctx.asides) throw new StripbayError('invalid', 'This server runs no agent to ask');
    await requireClaudeLogin(ctx);
  };
  return {
    '/api/tickets/:id/asides': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/asides'>) => {
        await requireAnswerer();
        return json(askAside(ctx.store, req.params.id, parseNewAside(await req.json())), 201);
      }),
    },
    // Follows up on the answer of a question, in its thread.
    '/api/asides/:id/follow-ups': {
      POST: guarded(ctx, async (req: BunRequest<'/api/asides/:id/follow-ups'>) => {
        await requireAnswerer();
        return json(followUpAside(ctx.store, numericId(req.params.id), parseNewAside(await req.json())), 201);
      }),
    },
    // Asks again a question that got no answer.
    '/api/asides/:id/ask': {
      POST: guarded(ctx, async (req: BunRequest<'/api/asides/:id/ask'>) => {
        await requireAnswerer();
        return json(askAgain(ctx.store, numericId(req.params.id)));
      }),
    },
  };
}

// Every side question gets its answer from a copy of the session it asks: the server answers what waits, at start
// (a restart cut the copy short) and after each change. Returns how to stop. Without an agent to ask, nothing waits.
export function answerAsides(ctx: ServerContext): () => void {
  const answerer = ctx.asides;
  if (!answerer) return () => {};
  const waiting = () => pendingAsides(ctx.store).filter(({ eventId }) => !ctx.asking.has(eventId));
  const answerWaiting = () => void startWaiting(ctx, waiting, (pending) => answerInBackground(ctx, answerer, pending));
  answerWaiting();
  return ctx.changes.subscribe(answerWaiting);
}

// Answers a side question without making anything wait for the model. The copy of the session runs under an id of
// its own, kept out of the running sessions the pages list. A failure is told on the question, where the owner asks
// again, and journaled.
function answerInBackground(ctx: ServerContext, answerer: AsideAnswerer, pending: PendingAside): void {
  const { eventId, ...brief } = pending;
  const copyId = crypto.randomUUID();
  ctx.asking.add(eventId);
  ctx.copies.add(copyId);
  Promise.resolve()
    .then(() => answerer(brief, copyId))
    .then(
      (answer) => setAsideAnswer(ctx.store, eventId, answer),
      (error: unknown) => {
        setAsideError(ctx.store, eventId, error instanceof Error ? error.message : String(error));
        const title = `Side question on ${brief.ticketId} not answered`;
        const detail = failureDetail(error);
        recordJournal(ctx.store, { source: 'agents', kind: 'problem', title, detail, ticketId: brief.ticketId });
      },
    )
    .finally(() => {
      ctx.asking.delete(eventId);
      ctx.copies.delete(copyId);
      ctx.changes.notify();
    });
}
