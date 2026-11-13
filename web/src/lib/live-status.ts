// What a running Claude Code session is doing, in plain words, from the status it writes in its session file.
// Its dot pings green on `busy`, a turn under way, and amber on `waiting`, stopped on the owner. `shell` is a
// turn over while a background command still runs: an agent watching its ticket with `docket wait --follow`.
export interface LiveStatus {
  label: string;
  hint: string;
}

const LIVE_STATUSES: ReadonlyMap<string, LiveStatus> = new Map([
  ['busy', { label: 'working', hint: 'Working on a turn' }],
  ['waiting', { label: 'needs you', hint: 'Waiting for you: a question or a permission prompt' }],
  ['shell', { label: 'watching', hint: 'Done with its turn, a background command still runs (a watch, a server)' }],
  ['idle', { label: 'idle', hint: 'Done with its turn, waiting for a prompt' }],
]);

export function liveStatus(status: string): LiveStatus {
  return LIVE_STATUSES.get(status) ?? { label: status, hint: `Claude Code reports "${status}"` };
}
