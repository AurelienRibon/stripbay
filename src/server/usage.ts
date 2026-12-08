import type { Store } from '../core/db';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import type { ClaudeUsage } from '../core/types';
import type { UsageReader } from '../core/usage';
import type { ChangeHub } from './changes';
import { guarded, json, type ServerContext } from './http';

// GET: how much of the owner's Claude plan is used, as last read. Null when Stripbay reads no usage, has none yet, or
// the login has no plan limits.
export function usageRoutes(ctx: ServerContext) {
  return {
    '/api/usage': { GET: guarded(ctx, () => json(ctx.usage?.latest() ?? null)) },
  };
}

export interface UsageWatch {
  latest(): ClaudeUsage | null;
  stop(): void;
}

export const USAGE_EVERY_MS = 5 * 60_000;

// Reads the usage now, then every few minutes. Pages are told when a number moved. A reading that fails is
// journaled and leaves the last one in place.
export function watchUsage(
  store: Store,
  read: UsageReader,
  changes: ChangeHub,
  onRun: () => void = () => {},
  intervalMs = USAGE_EVERY_MS,
): UsageWatch {
  let latest: ClaudeUsage | null = null;
  const check = async () => {
    try {
      const usage = await read();
      if (JSON.stringify(usage) !== JSON.stringify(latest)) changes.notify();
      latest = usage;
    } catch (error) {
      recordJournal(store, { source: 'usage', kind: 'problem', title: READ_FAILED, detail: failureDetail(error) });
    }
    onRun();
  };
  void check();
  const timer = setInterval(() => void check(), intervalMs);
  return { latest: () => latest, stop: () => clearInterval(timer) };
}

// What the last reading found, for the list of loops: "5-hour 12%, Week 65%, Fable 40% used".
export function usageState(usage: ClaudeUsage | null): string {
  if (!usage) return '';
  return `${usage.windows.map((window) => `${window.name} ${Math.floor(window.usedPercent)}%`).join(', ')} used`;
}

const READ_FAILED = 'Could not read the Claude usage';
