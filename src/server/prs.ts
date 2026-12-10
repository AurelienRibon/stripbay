import type { BunRequest } from 'bun';
import { getApp } from '../core/apps';
import type { Store } from '../core/db';
import { failureDetail, homePath, recordJournal } from '../core/stripbay-journal';
import { StripbayError } from '../core/errors';
import { isUnsettled } from '../core/pr-rules';
import { closePr, hostFailure, syncPrs, type PrHost } from '../core/pr-sync';
import { stripbayMayMerge, getPr, prsToClose, prsToWatch, requirePrRef, ticketPrs } from '../core/prs';
import { getTicket, getTicketDetail } from '../core/tickets';
import type { JournalKind, PrBrief } from '../core/types';
import { commitsBetween, pullMain } from '../update/checkout';
import type { ChangeHub } from './changes';
import { guarded, json, type ServerContext } from './http';

// Keeps the pull requests of the tickets in step with GitHub, merges those of approved tickets and closes
// those of dropped ones. Once merged, the local checkouts of their apps follow origin/main.
export interface PrSync {
  // Reads the ticket's pull requests again now, and merges what is ready.
  refreshTicket(ticketId: string): Promise<void>;
  // Closes the pull requests of the dropped ticket that no other ticket still needs.
  closeTicket(ticketId: string): Promise<void>;
  stop(): void;
}

export const SYNC_EVERY_MS = 60_000;

// How often the pull requests are read. An unsettled one (see isUnsettled) is read more often, for as long as
// something new was read of it in the last `unsettledForMs`: one nobody repairs goes back to the slow pace.
export interface PrSyncPace {
  everyMs: number;
  unsettledEveryMs: number;
  unsettledForMs: number;
}

export const SYNC_PACE: PrSyncPace = { everyMs: SYNC_EVERY_MS, unsettledEveryMs: 10_000, unsettledForMs: 15 * 60_000 };

export interface PrSyncHooks {
  onMerged?: () => void; // a sync found or made one merged, and the checkouts of its apps were pulled
  onBlocked?: (ticketIds: string[]) => void; // a sync found a new reason it cannot merge a pull request of these
  onRun?: () => void; // a periodic sync is over
}

export function prRoutes(ctx: ServerContext) {
  return {
    '/api/tickets/:id/prs/refresh': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/prs/refresh'>) => {
        const ticket = getTicket(ctx.store, req.params.id);
        await ctx.prs?.refreshTicket(ticket.id);
        return json(getTicketDetail(ctx.store, ticket.id, ctx.live()));
      }),
    },
    // Any pull request, read from GitHub as the pointer reaches its link: ?url=<its URL>.
    '/api/prs/brief': {
      GET: guarded(ctx, async (req) => json(await readBrief(ctx.prHost, new URL(req.url).searchParams.get('url')))),
    },
  };
}

// Syncs at start, then every minute, the pull requests whose state may still matter. Those about to change are
// synced every few seconds: a conflict resolved and pushed is gone, and the pull request merged, right away.
export function startPrSync(
  store: Store,
  host: PrHost,
  changes: ChangeHub,
  { onMerged = () => {}, onBlocked = () => {}, onRun = () => {} }: PrSyncHooks = {},
  pace = SYNC_PACE,
): PrSync {
  const running = new Map<string, Promise<void>>();
  const track = (url: string, task: () => Promise<void>): Promise<void> => {
    const started = task().finally(() => running.delete(url));
    running.set(url, started);
    return started;
  };

  // A pull request already being synced is not synced twice at once: it would be merged twice.
  const syncOne = (url: string): Promise<void> =>
    running.get(url) ??
    track(url, async () => {
      const before = getPr(store, url)?.mergeBlocker ?? null;
      await syncPrs(store, host, [url]);
      const after = getPr(store, url)?.mergeBlocker ?? null;
      if (after !== null && after !== before) onBlocked((getPr(store, url)?.links ?? []).map((link) => link.ticketId));
    });

  // Closed once the sync in flight is over, which would otherwise save it as still open.
  const closeOne = async (url: string): Promise<void> => {
    while (running.has(url)) await running.get(url);
    return track(url, () => closePr(store, host, url));
  };

  const sync = async (urls: string[], each = syncOne): Promise<void> => {
    const before = shownState(store, urls);
    const unmerged = urls.filter((url) => !isMerged(store, url));
    await Promise.all(urls.map(each));
    if (shownState(store, urls) !== before) changes.notify();
    const merged = unmerged.filter((url) => isMerged(store, url));
    if (merged.length) void pullCheckouts(store, appPaths(store, merged)).then(onMerged);
  };

  const run = (urls: string[]): Promise<void> =>
    sync(urls).catch((error: unknown) => {
      recordJournal(store, { source: 'prs', kind: 'problem', title: 'PR sync failed', detail: failureDetail(error) });
    });
  const tick = () => void run(prsToWatch(store)).finally(onRun);
  const stillMoves = trackMoves(store, pace.unsettledForMs);
  const quickTick = () => void run(prsToWatch(store).filter(stillMoves));
  tick();
  const timers = [setInterval(tick, pace.everyMs), setInterval(quickTick, pace.unsettledEveryMs)];

  return {
    refreshTicket(ticketId) {
      const prs = ticketPrs(store, ticketId).filter((pr) => pr.state !== 'merged');
      return sync(prs.map((pr) => pr.url));
    },
    closeTicket(ticketId) {
      return sync(prsToClose(store, ticketId), closeOne);
    },
    stop: () => timers.forEach(clearInterval),
  };
}

// GitHub's answer, else its reason for giving none, for the tooltip to show.
async function readBrief(host: PrHost | null, url: string | null): Promise<PrBrief> {
  if (!host) throw new StripbayError('failed', 'This server reads no pull request');
  const pr = requirePrRef(url ?? '');
  return host.brief(pr).catch((error: unknown) => {
    throw new StripbayError('failed', hostFailure(error));
  });
}

// Tells whether a pull request is unsettled with something new shown of it in the last `forMs`. One whose last
// read failed waits for the slow pace: its failure is journaled at every read.
function trackMoves(store: Store, forMs: number): (url: string) => boolean {
  const seen = new Map<string, { state: string; since: number }>();
  return (url) => {
    const pr = getPr(store, url);
    if (!pr || pr.refreshError !== null || !isUnsettled(pr, stripbayMayMerge(store, url))) {
      seen.delete(url);
      return false;
    }
    const state = shownState(store, [url]);
    const last = seen.get(url);
    const since = last?.state === state ? last.since : Date.now();
    seen.set(url, { state, since });
    return Date.now() - since < forMs;
  };
}

function isMerged(store: Store, url: string): boolean {
  return getPr(store, url)?.state === 'merged';
}

// Where the apps of the pull requests' tickets live on this machine.
function appPaths(store: Store, urls: string[]): Set<string> {
  const links = urls.flatMap((url) => getPr(store, url)?.links ?? []);
  return new Set(links.flatMap((link) => getApp(store, getTicket(store, link.ticketId).app).paths));
}

// One after the other: two paths of an app may be the same repository. Each checkout pulled, or left behind
// with why, is journaled: a problem only when git failed, the owner's own work in it is left alone on purpose.
async function pullCheckouts(store: Store, paths: Set<string>): Promise<void> {
  for (const path of paths) {
    const where = homePath(path);
    const note = (kind: JournalKind, title: string, detail = '') =>
      recordJournal(store, { source: 'checkouts', kind, title, detail });
    const pull = await pullMain(path, (output) => note('problem', `Could not fetch origin/main in ${where}`, output));
    if (pull.state === 'pulled') {
      const commits = await commitsBetween(path, pull.from, pull.to).catch(() => '');
      note('action', `Pulled ${where} to ${pull.to.slice(0, 7)}`, commits);
    } else if (pull.state !== 'current') {
      note(pull.state === 'failed' ? 'problem' : 'action', `${where} not pulled: ${pull.why}`);
    }
  }
}

// What the UI shows of the pull requests: a sync that changes none of it needs no live update.
function shownState(store: Store, urls: string[]): string {
  return JSON.stringify(urls.map((url) => ({ ...getPr(store, url), refreshedAt: null })));
}
