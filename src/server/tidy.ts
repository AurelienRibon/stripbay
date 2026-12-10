import type { Store } from '../core/db';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import type { LiveMap } from '../core/live';
import { parsePrUrl, type PrRef } from '../core/pr-rules';
import type { PrHost } from '../core/pr-sync';
import { markTidied, prsToTidy, saveHead, type PrToTidy, type Tidied } from '../core/tidy';
import { findBranchWork, removeBranchWork, whyKeep, type BranchWork } from '../git/tidy';
import { isOwnName } from '../git/worktree';
import type { ChangeHub } from './changes';
import { isInside, stopProcessesIn } from './processes';

export const TIDY_EVERY_MS = 60_000;

export type FolderStopper = (folder: string) => Promise<unknown>;
// Each one may read GitHub and talk to origin: a backlog is worked through over a few minutes.
const PER_SWEEP = 5;

// Tidies up after the pull requests whose work is over (core/tidy.ts), at start then every minute: their
// worktree, their branch here and on origin. Returns how to stop.
export function tidyFinishedWork(
  store: Store,
  host: PrHost,
  readLive: () => LiveMap,
  changes: ChangeHub,
  onRun: () => void = () => {},
  everyMs = TIDY_EVERY_MS,
): () => void {
  const unreadable = new Set<string>();
  let sweeping = false;
  const sweep = async (): Promise<void> => {
    if (sweeping) return;
    sweeping = true;
    await tidyOnce(store, host, readLive(), unreadable)
      .then((tidied) => tidied && changes.notify())
      .catch((error: unknown) =>
        recordJournal(store, {
          source: 'tidy',
          kind: 'problem',
          title: 'Tidying up failed',
          detail: failureDetail(error),
        }),
      )
      .finally(() => {
        sweeping = false;
        onRun();
      });
  };
  void sweep();
  const timer = setInterval(() => void sweep(), everyMs);
  return () => clearInterval(timer);
}

// One round, of a few pull requests at most: one left for later, a session still in its worktree, is not
// counted. A pull request GitHub could not be read for is added to `unreadable` and left alone from then on.
// What still runs in a worktree is stopped with `stopIn` before it goes. Returns whether any was tidied up after.
export async function tidyOnce(
  store: Store,
  host: PrHost,
  live: LiveMap,
  unreadable: Set<string>,
  stopIn: FolderStopper = stopProcessesIn,
): Promise<boolean> {
  let tidied = 0;
  for (const pr of prsToTidy(store, live)) {
    if (tidied === PER_SWEEP) break;
    if (unreadable.has(pr.url)) continue;
    const ref = parsePrUrl(pr.url);
    const known = ref && (await withHead(store, host, ref, pr).catch(() => null));
    if (!ref || !known) unreadable.add(pr.url);
    else if (await tidyPr(store, ref, known, live, stopIn)) tidied += 1;
  }
  return tidied > 0;
}

// A pull request Stripbay knew before it kept what it merges is read once more.
async function withHead(store: Store, host: PrHost, ref: PrRef, pr: PrToTidy): Promise<PrToTidy> {
  if (pr.headBranch !== null) return pr;
  const { head, headBranch } = await host.view(ref);
  saveHead(store, pr.url, head, headBranch);
  return { ...pr, head, headBranch };
}

// False when a session still sits in the worktree: it is left for a later round. What git refuses stays, with
// its reason. A branch that is not named after a ticket of the pull request (develop, a fork's main) is not
// work Stripbay knows: nothing of it is touched.
async function tidyPr(store: Store, ref: PrRef, pr: PrToTidy, live: LiveMap, stopIn: FolderStopper): Promise<boolean> {
  const tidied: Tidied = { removed: [], kept: [] };
  const branch = pr.headBranch ?? '';
  const folders = pr.ticketIds.some((id) => isOwnName(branch, id.toLowerCase())) ? pr.folders : [];
  for (const folder of folders) {
    const work = await findBranchWork(folder, ref, branch).catch(() => null);
    if (!work) continue;
    if (work.worktree && hasSession(live, work.worktree)) return false;
    try {
      const why = await whyKeep(work, pr.head, !pr.merged);
      if (why) tidied.kept.push(why);
      else tidied.removed.push(...(await remove(work, pr, stopIn)));
    } catch (error) {
      tidied.kept.push(error instanceof Error ? error.message : String(error));
    }
  }
  markTidied(store, ref, pr.ticketIds, tidied);
  return true;
}

async function remove(work: BranchWork, pr: PrToTidy, stopIn: FolderStopper): Promise<string[]> {
  if (work.worktree) await stopIn(work.worktree);
  return removeBranchWork(work, pr.head, !pr.merged);
}

// A Claude Code session that runs in the folder, working or not: its owner is not done there.
export function hasSession(live: LiveMap, folder: string): boolean {
  return [...live.values()].some((session) => isInside(folder)(session.cwd));
}
