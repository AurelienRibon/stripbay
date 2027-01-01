import { getApp, listApps } from '../core/apps';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import {
  applyRewrite,
  draftImages,
  finishRewrite,
  ownerTitles,
  pendingRewrites,
  typedText,
  type PendingRewrite,
} from '../core/rewrite';
import type { JournalKind } from '../core/types';
import { startWaiting } from './claude-login';
import type { ServerContext } from './http';

// Every new ticket goes through the rewrite, from the quick add bar or from `stripbay add`, which writes to the
// database directly: the server rewrites what waits, at start (tickets added while it was down) and after each
// change. Returns how to stop.
export function rewriteNewTickets(ctx: ServerContext): () => void {
  const waiting = () => pendingRewrites(ctx.store).filter(({ ticket }) => !ctx.rewriting.has(ticket.id));
  const rewriteWaiting = () => void startWaiting(ctx, waiting, (pending) => rewriteInBackground(ctx, pending));
  rewriteWaiting();
  return ctx.changes.subscribe(rewriteWaiting);
}

// Rewrites a ticket and picks its settings left on auto, without making anything wait for the model. A failure
// leaves the ticket as written. Both are journaled. Without a rewriter, the ticket stays as written.
function rewriteInBackground(ctx: ServerContext, { ticket, auto }: PendingRewrite): void {
  const { name, tags } = getApp(ctx.store, ticket.app);
  const draft = {
    text: auto.title ? '' : typedText(ticket), // the title stands in for the files, it was not typed
    ownerTitles: auto.title ? ownerTitles(ctx.store) : [],
    type: auto.type ? null : ticket.type,
    author: ticket.createdBy,
  };
  const offered = ticket.tags.length ? [] : tags.map((tag) => tag.name); // the tags chosen stay
  const apps = listApps(ctx.store).map((app) => ({ name: app.name, prefix: app.prefix }));
  const note = (kind: JournalKind, title: string, detail = '') =>
    recordJournal(ctx.store, { source: 'rewrite', kind, title, detail, ticketId: ticket.id });
  ctx.rewriting.add(ticket.id);
  Promise.resolve()
    .then(() =>
      ctx.rewriter?.({ ...draft, app: { name }, tags: offered, apps, images: draftImages(ctx.store, ticket.id) }),
    )
    .then((rewrite) => {
      if (!rewrite) return;
      applyRewrite(ctx.store, ticket, rewrite, auto);
      note('action', `Rewrote ${ticket.id} with a model`);
    })
    .catch((error: unknown) => note('problem', `${ticket.id} not rewritten, left as written`, failureDetail(error)))
    .finally(() => {
      finishRewrite(ctx.store, ticket.id);
      ctx.rewriting.delete(ticket.id);
      ctx.changes.notify();
    });
}
