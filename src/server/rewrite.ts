import { getApp } from '../core/apps';
import { applyRewrite, finishRewrite, pendingRewrites, typedText, type PendingRewrite } from '../core/rewrite';
import type { ServerContext } from './http';

// Every new ticket goes through the rewrite, from the quick add bar or from `docket add`, which writes to the
// database directly: the server rewrites what waits, at start (tickets added while it was down) and after each
// change. Returns how to stop.
export function rewriteNewTickets(ctx: ServerContext): () => void {
  const rewriteWaiting = () => {
    for (const pending of pendingRewrites(ctx.store)) {
      if (!ctx.rewriting.has(pending.ticket.id)) rewriteInBackground(ctx, pending);
    }
  };
  rewriteWaiting();
  return ctx.changes.subscribe(rewriteWaiting);
}

// Rewrites a ticket and picks its settings left on auto, without making anything wait for the model. A failure
// leaves the ticket as written and goes to the server log. Without a rewriter, the ticket stays as written.
function rewriteInBackground(ctx: ServerContext, { ticket, auto }: PendingRewrite): void {
  const { name, description, tags } = getApp(ctx.store, ticket.app);
  const draft = { text: typedText(ticket), type: auto.type ? null : ticket.type, author: ticket.createdBy };
  const offered = ticket.tags.length ? [] : tags.map((tag) => tag.name); // the tags chosen stay
  ctx.rewriting.add(ticket.id);
  Promise.resolve(ctx.rewriter?.({ ...draft, app: { name, description }, tags: offered }) ?? null)
    .then((rewrite) => {
      if (rewrite) applyRewrite(ctx.store, ticket, rewrite, auto);
    })
    .catch((error: unknown) => console.error(`Could not rewrite ${ticket.id}:`, error))
    .finally(() => {
      finishRewrite(ctx.store, ticket.id);
      ctx.rewriting.delete(ticket.id);
      ctx.changes.notify();
    });
}
