import { getApp } from '../core/apps';
import { applyRewrite, typedText, type AutoFields } from '../core/rewrite';
import type { Ticket } from '../core/types';
import type { ServerContext } from './http';

// Rewrites a ticket typed in the quick add bar, and picks its settings left on auto, without making the
// request wait for the model. A failure leaves the ticket as typed and goes to the server log.
// The ticket is listed as rewriting meanwhile, so the UI can show it is being worked on.
export function rewriteInBackground(ctx: ServerContext, typed: Ticket, auto: AutoFields): void {
  if (!ctx.rewriter) return;
  const { name, description } = getApp(ctx.store, typed.app);
  ctx.rewriting.add(typed.id);
  ctx
    .rewriter({ text: typedText(typed), type: auto.type ? null : typed.type, app: { name, description } })
    .then((rewrite) => {
      if (rewrite) applyRewrite(ctx.store, typed, rewrite, auto);
    })
    .catch((error: unknown) => console.error(`Could not rewrite ${typed.id}:`, error))
    .finally(() => {
      ctx.rewriting.delete(typed.id);
      ctx.changes.notify();
    });
}
