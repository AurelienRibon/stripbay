import type { LiveState } from '../../../src/core/types';

// What a running Claude Code session is doing, in plain words, from the status it writes in its session file.
// `shell` is a turn over while a background command still runs, its `stripbay claim` or a server: idle all the
// same. A session whose last turn ended on an API error is stopped, whatever its status says. Whether the
// session hears the owner is another matter (presence.ts).
export interface LiveStatus {
  label: string;
  hint: string;
}

const LIVE_STATUSES: ReadonlyMap<string, LiveStatus> = new Map([
  ['busy', { label: 'working', hint: 'Working on a turn' }],
  ['waiting', { label: 'needs you', hint: 'Waiting for you: a question or a permission prompt' }],
  ['shell', { label: 'idle', hint: 'Done with its turn, a background command still runs (its claim, a server)' }],
  ['idle', { label: 'idle', hint: 'Done with its turn, waiting for a prompt' }],
]);

export function liveStatus({ status, apiError }: Pick<LiveState, 'status' | 'apiError'>): LiveStatus {
  if (apiError) return { label: 'stopped on an error', hint: apiError.message };
  return LIVE_STATUSES.get(status) ?? { label: status, hint: `Claude Code reports "${status}"` };
}
