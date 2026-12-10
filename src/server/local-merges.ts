import { nowIso, writeTx, type Store } from '../core/db';
import type { LiveMap } from '../core/live';
import {
  blockLocalMerge,
  localMergesToMake,
  localMergesToTidy,
  markLocalMerged,
  markLocalTidied,
  type LocalMergeToMake,
  type LocalMergeToTidy,
} from '../core/local-merges';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import type { Tidied } from '../core/tidy';
import { squashLocally } from '../git/local-merge';
import { findBranchWork, removeBranchWork, whyKeep } from '../git/tidy';
import type { ChangeHub } from './changes';
import { hasSession, type FolderStopper } from './tidy';
import { stopProcessesIn } from './processes';

// Merges the branches the owner approved in repositories without GitHub (core/local-merges.ts): right after his
// approval, then at every round while one is blocked. Once their work is at rest, tidies up after them: their
// worktree and their branch, as after a pull request.
export interface LocalMerges {
  // The owner just approved the ticket: its branch is merged now, not at the next round.
  mergeTicket(ticketId: string): Promise<void>;
  stop(): void;
}

export const LOCAL_MERGES_EVERY_MS = 60_000;

export interface LocalMergeHooks {
  onBlocked?: (ticketIds: string[]) => void; // a merge was not made, for a new reason
  onRun?: () => void; // a round is over
}

export function startLocalMerges(
  store: Store,
  readLive: () => LiveMap,
  changes: ChangeHub,
  { onBlocked = () => {}, onRun = () => {} }: LocalMergeHooks = {},
  everyMs = LOCAL_MERGES_EVERY_MS,
  stopIn: FolderStopper = stopProcessesIn,
): LocalMerges {
  const running = new Map<string, Promise<void>>();
  // A merge already being made is not made twice at once.
  const mergeOnce = (merge: LocalMergeToMake): Promise<void> => {
    const pending = running.get(merge.ticketId);
    if (pending) return pending;
    const started = makeMerge(store, merge, onBlocked).finally(() => running.delete(merge.ticketId));
    running.set(merge.ticketId, started);
    return started;
  };
  const merge = async (merges: LocalMergeToMake[]): Promise<void> => {
    await Promise.all(merges.map(mergeOnce));
    if (merges.length) changes.notify();
  };
  let sweeping = false;
  const round = async (): Promise<void> => {
    if (sweeping) return;
    sweeping = true;
    await merge(localMergesToMake(store))
      .then(() => tidyLocalMerges(store, readLive(), stopIn))
      .then((tidied) => tidied && changes.notify())
      .catch((error: unknown) =>
        recordJournal(store, {
          source: 'prs',
          kind: 'problem',
          title: 'Local merges failed',
          detail: failureDetail(error),
        }),
      )
      .finally(() => {
        sweeping = false;
        onRun();
      });
  };
  void round();
  const timer = setInterval(() => void round(), everyMs);
  return {
    mergeTicket: (ticketId) => merge(localMergesToMake(store, ticketId)),
    stop: () => clearInterval(timer),
  };
}

// Merged, journaled on the ticket for its agent. Not merged, journaled once per reason, and its agent resumed to
// repair it.
async function makeMerge(
  store: Store,
  merge: LocalMergeToMake,
  onBlocked: (ticketIds: string[]) => void,
): Promise<void> {
  const message = { subject: merge.subject, body: merge.body };
  const outcome = await squashLocally(merge.root, merge.branch, merge.base, message).catch((error: unknown) => ({
    merged: false as const,
    why: error instanceof Error ? error.message : String(error),
  }));
  const at = nowIso();
  if (outcome.merged) return writeTx(store, () => markLocalMerged(store, merge, outcome.head, outcome.commit, at));
  if (writeTx(store, () => blockLocalMerge(store, merge, outcome.why, at))) onBlocked([merge.ticketId]);
}

// Each merge at rest whose worktree no session sits in: what it left goes, unless git or the work says it stays.
// What still runs in a worktree is stopped with `stopIn` before it goes. Returns whether any was tidied up after.
export async function tidyLocalMerges(store: Store, live: LiveMap, stopIn: FolderStopper): Promise<boolean> {
  let tidied = false;
  for (const merge of localMergesToTidy(store, live)) {
    const done = await tidyMerge(merge, live, stopIn);
    if (!done) continue;
    markLocalTidied(store, merge, done);
    tidied = true;
  }
  return tidied;
}

// Null while a session still sits in the worktree: it is left for a later round.
async function tidyMerge(merge: LocalMergeToTidy, live: LiveMap, stopIn: FolderStopper): Promise<Tidied | null> {
  const tidied: Tidied = { removed: [], kept: [] };
  const work = await findBranchWork(merge.root, null, merge.branch).catch(() => null);
  if (!work) return tidied;
  if (work.worktree && hasSession(live, work.worktree)) return null;
  try {
    const why = await whyKeep(work, merge.head, false);
    if (why) tidied.kept.push(why);
    else {
      if (work.worktree) await stopIn(work.worktree);
      tidied.removed.push(...(await removeBranchWork(work, null, false)));
    }
  } catch (error) {
    tidied.kept.push(error instanceof Error ? error.message : String(error));
  }
  return tidied;
}
