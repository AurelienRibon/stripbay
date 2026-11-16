import type { Store } from '../core/db';
import type { LiveMap } from '../core/live';
import { parsePrUrl, type PrRef } from '../core/pr-rules';
import type { PrHost } from '../core/pr-sync';
import { markTidied, prsToTidy, saveHead, type PrToTidy, type Tidied } from '../core/tidy';
import { findBranchWork, removeBranchWork, whyKeep, type BranchWork } from '../git/tidy';
import type { ChangeHub } from './changes';
import { isInside, stopProcessesIn } from './processes';

const CHECK_EVERY_MS = 60_000;
// Each one may read GitHub and talk to origin: a backlog is worked through over a few minutes.
const PER_SWEEP = 5;

// Tidies up after the pull requests whose work is over (core/tidy.ts), at start then every minute: their
// worktree, their branch here and on origin. Returns how to stop.
export function tidyFinishedWork(
  store: Store,
  host: PrHost,
  readLive: () => LiveMap,
  changes: ChangeHub,
  everyMs = CHECK_EVERY_MS,
): () => void {
  const unreadable = new Set<string>();
  let sweeping = false;
  const sweep = async (): Promise<void> => {
    if (sweeping) return;
    sweeping = true;
    await tidyOnce(store, host, readLive(), unreadable)
      .then((tidied) => tidied && changes.notify())
      .catch((error: unknown) => console.error('Tidying up failed:', error))
      .finally(() => (sweeping = false));
  };
  void sweep();
  const timer = setInterval(() => void sweep(), everyMs);
  return () => clearInterval(timer);
}

// One round. A pull request GitHub could not be read for is added to `unreadable` and left alone from then on.
// Returns whether any was tidied up after.
export async function tidyOnce(store: Store, host: PrHost, live: LiveMap, unreadable: Set<string>): Promise<boolean> {
  const waiting = prsToTidy(store, live).filter((pr) => !unreadable.has(pr.url));
  let tidied = false;
  for (const pr of waiting.slice(0, PER_SWEEP)) {
    const ref = parsePrUrl(pr.url);
    const known = ref && (await withHead(store, host, ref, pr).catch(() => null));
    if (!ref || !known) unreadable.add(pr.url);
    else tidied = (await tidyPr(store, ref, known, live)) || tidied;
  }
  return tidied;
}

// A pull request Docket knew before it kept what it merges is read once more.
async function withHead(store: Store, host: PrHost, ref: PrRef, pr: PrToTidy): Promise<PrToTidy> {
  if (pr.headBranch !== null) return pr;
  const { head, headBranch } = await host.view(ref);
  saveHead(store, pr.url, head, headBranch);
  return { ...pr, head, headBranch };
}

// False when a session still sits in the worktree: it is left for a later round. What git refuses stays, with
// its reason.
async function tidyPr(store: Store, ref: PrRef, pr: PrToTidy, live: LiveMap): Promise<boolean> {
  const tidied: Tidied = { removed: [], kept: [] };
  for (const folder of pr.folders) {
    const work = await findBranchWork(folder, ref, pr.headBranch ?? '').catch(() => null);
    if (!work) continue;
    if (work.worktree && hasSession(live, work.worktree)) return false;
    try {
      const why = await whyKeep(work, pr.head, !pr.merged);
      if (why) tidied.kept.push(why);
      else tidied.removed.push(...(await remove(work, pr)));
    } catch (error) {
      tidied.kept.push(error instanceof Error ? error.message : String(error));
    }
  }
  markTidied(store, ref, pr.ticketIds, tidied);
  return true;
}

async function remove(work: BranchWork, pr: PrToTidy): Promise<string[]> {
  if (work.worktree) await stopProcessesIn(work.worktree);
  return removeBranchWork(work, pr.head, !pr.merged);
}

// A Claude Code session that runs in the folder, working or not: its owner is not done there.
function hasSession(live: LiveMap, folder: string): boolean {
  return [...live.values()].some((session) => isInside(folder)(session.cwd));
}
