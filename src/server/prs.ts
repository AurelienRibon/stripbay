import type { BunRequest } from 'bun';
import type { Store } from '../core/db';
import { syncPrs, type PrHost } from '../core/pr-sync';
import { getPr, prsToWatch, ticketPrs } from '../core/prs';
import { getTicket, getTicketDetail } from '../core/tickets';
import type { ChangeHub } from './changes';
import { guarded, json, type ServerContext } from './http';

// Keeps the pull requests of the tickets in step with GitHub, and merges those of approved tickets.
export interface PrSync {
  // Reads the ticket's pull requests again now, and merges what is ready.
  refreshTicket(ticketId: string): Promise<void>;
  stop(): void;
}

const SYNC_EVERY_MS = 60_000;

export function prRoutes(ctx: ServerContext) {
  return {
    '/api/tickets/:id/prs/refresh': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/prs/refresh'>) => {
        const ticket = getTicket(ctx.store, req.params.id);
        await ctx.prs?.refreshTicket(ticket.id);
        return json(getTicketDetail(ctx.store, ticket.id, ctx.live()));
      }),
    },
  };
}

// Syncs at start, then every minute, the pull requests whose state may still matter. `onMerged` is
// called when a sync finds or makes one merged.
export function startPrSync(
  store: Store,
  host: PrHost,
  changes: ChangeHub,
  onMerged: () => void = () => {},
  everyMs = SYNC_EVERY_MS,
): PrSync {
  const running = new Map<string, Promise<void>>();

  // A pull request already being synced is not synced twice at once: it would be merged twice.
  const syncOne = (url: string): Promise<void> => {
    const current = running.get(url);
    if (current) return current;
    const started = syncPrs(store, host, [url]).finally(() => running.delete(url));
    running.set(url, started);
    return started;
  };

  const sync = async (urls: string[]): Promise<void> => {
    const before = shownState(store, urls);
    const mergedBefore = mergedAmong(store, urls);
    await Promise.all(urls.map(syncOne));
    if (shownState(store, urls) !== before) changes.notify();
    if (mergedAmong(store, urls) > mergedBefore) onMerged();
  };

  const tick = () => void sync(prsToWatch(store)).catch((error: unknown) => console.error('PR sync failed:', error));
  tick();
  const timer = setInterval(tick, everyMs);

  return {
    refreshTicket(ticketId) {
      const prs = ticketPrs(store, ticketId).filter((pr) => pr.state !== 'merged');
      return sync(prs.map((pr) => pr.url));
    },
    stop: () => clearInterval(timer),
  };
}

function mergedAmong(store: Store, urls: string[]): number {
  return urls.filter((url) => getPr(store, url)?.state === 'merged').length;
}

// What the UI shows of the pull requests: a sync that changes none of it needs no live update.
function shownState(store: Store, urls: string[]): string {
  return JSON.stringify(urls.map((url) => ({ ...getPr(store, url), refreshedAt: null })));
}
