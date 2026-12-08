import { journalSignature, listJournal } from '../core/stripbay-journal';
import type { Store } from '../core/db';
import type { JournalPage } from '../core/types';
import type { ChangeHub } from './changes';
import { guarded, json, type ServerContext } from './http';

// The entries the Journal page shows at most, the latest. `stripbay journal` reads them all.
const PAGE_ENTRIES = 500;

export function journalRoutes(ctx: ServerContext) {
  return {
    '/api/journal': {
      GET: guarded(ctx, () => {
        const page: JournalPage = { entries: listJournal(ctx.store, { limit: PAGE_ENTRIES }), loops: ctx.loops.list() };
        return json(page);
      }),
    },
  };
}

// The journal is written from the server itself, whose commits do not reach the change stream: the pages are told
// whenever it moves, so the Journal page follows it live. Returns how to stop.
export function watchJournal(store: Store, changes: ChangeHub, intervalMs = 1000): () => void {
  let known = journalSignature(store);
  const timer = setInterval(() => {
    const current = journalSignature(store);
    if (current === known) return;
    known = current;
    changes.notify();
  }, intervalMs);
  return () => clearInterval(timer);
}
