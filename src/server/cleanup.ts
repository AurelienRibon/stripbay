import type { Store } from '../core/db';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import type { AgentLauncher } from '../core/launch';
import { removeFinishedSessions } from '../core/launched';
import type { LiveMap } from '../core/live';

export const CLEANUP_EVERY_MS = 60_000;

// Removes from Claude Code the sessions Stripbay launched once their work is over (launched.ts), at start then
// every minute. Returns how to stop.
export function cleanUpSessions(
  store: Store,
  launcher: AgentLauncher,
  readLive: () => LiveMap,
  onRun: () => void = () => {},
  everyMs = CLEANUP_EVERY_MS,
): () => void {
  const refused = new Set<string>();
  let sweeping = false;
  // Removing takes a second per session: a sweep still running is not started again.
  const sweep = async (): Promise<void> => {
    if (sweeping) return;
    sweeping = true;
    await removeFinishedSessions(store, launcher, readLive(), refused)
      .catch((error: unknown) =>
        recordJournal(store, {
          source: 'cleanup',
          kind: 'problem',
          title: 'Session cleanup failed',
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
