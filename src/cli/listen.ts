import type { AgentCaller } from '../core/context';
import { dataVersion, type Store } from '../core/db';
import { lastEventAt } from '../core/events';
import { listened, startListening, stopListening } from '../core/listeners';
import { isSitting, readLiveSessions, type LiveMap } from '../core/live';
import { checkOwnerActions, type OwnerCheck } from '../core/owner-actions';
import { markTold, newsLines } from '../core/owner-news';
import { getTicket } from '../core/tickets';
import { tellMonitor } from './monitor-output';

const ORPHAN_CHECK_MS = 5000;
// An agent starts its claim again each time it ends, a turn that reads its whole context again: once all its
// tickets wait for the owner and nothing happens on them, it stops there.
const QUIET_MS = 30 * 60_000;
// When its own time is up, nothing happening for this long is enough: started again, the claim would end the same
// way a moment later, one more turn for nothing.
const CALM_MS = 10 * 60_000;
// A monitor of Claude Code lives 30 minutes at most, and delivers nothing of what its command prints as it is
// killed: the claim ends before that, and says what comes next.
export const LIFE_MS = 29 * 60_000;
// An approved ticket may still get a word from the owner (deploy it, check it runs): listening goes on until
// nothing happened on it, and its session sat idle, for this long. Longer than the rest after which Docket
// removes a session it launched (REST_MS, launched.ts): that one goes first and its claim with it, rather than
// the claim ending and waking the agent up for a turn about nothing.
export const AFTERWORD_MS = 15 * 60_000;
// A session in the middle of a turn is looked at again this often.
const BUSY_CHECK_MS = 60_000;
const ALL_CLOSED = 'Nothing left to listen for: every ticket is closed.';

// How a claim listens: how often it looks for changes, how long a comment that may be the first half of a send
// back waits for its status change, how long it lives without a timeout, how it speaks to its monitor, and
// where it reads the Claude Code sessions running now.
export interface Listener {
  pollMs: number;
  settleMs: number;
  lifeMs: number;
  say: (text: string) => Promise<void>;
  liveSessions: () => LiveMap;
}

export const CLAIM_LISTENER: Listener = {
  pollMs: 2000,
  settleMs: 1000,
  lifeMs: LIFE_MS,
  say: tellMonitor,
  liveSessions: () => readLiveSessions(),
};

// What an agent's claim listens with: when the session started listening (`since`), what the owner did before
// this claim (`heard`), and how long it runs at most. Null: its own life, after which it says whether to start
// it again.
export interface Listening {
  since: string;
  heard: OwnerCheck;
  timeoutMs: number | null;
}

// The second half of `docket claim` for an agent: stays open and prints what the owner does on the tickets,
// and what Docket journals of their pull requests, as it comes. Each batch is printed at once, so a monitor
// delivers it as one notification. What was printed is remembered for the session: a claim started again
// repeats nothing, and the owner sees his words reached it.
// Ends for good once every ticket is closed and the owner had the time to add a word to the approved ones, or
// after half an hour with nothing happening on tickets that all wait for the owner. When its time is up, ten
// minutes of that are enough; otherwise it only stops, for the agent to start it again.
export async function listen(
  store: Store,
  ticketIds: string[],
  session: AgentCaller,
  { since, heard, timeoutMs }: Listening,
  listener = CLAIM_LISTENER,
): Promise<string | void> {
  const { sessionId } = session;
  startListening(store, ticketIds, sessionId, process.pid, since);
  const over = (lastWords: string) => {
    stopListening(store, sessionId, process.pid, true);
    return lastWords;
  };
  const changed = changeWatcher(store, listener.pollMs);
  const deadline = Date.now() + (timeoutMs ?? listener.lifeMs);
  let ids = ticketIds;
  let check = heard;
  for (;;) {
    await tell(store, ids, session, check, listener);
    const { kept, takenOver } = listened(store, ids, sessionId, process.pid);
    if (takenOver.length) await listener.say(takenOverLine(takenOver));
    ids = kept;
    if (!ids.length) return;
    check = await settledCheck(store, ids, check.since, sessionId, listener.settleMs);
    if (check.actions.length) continue;
    const end = check.open.length ? quietEnd(store, ids, since) : afterwordEnd(store, ids, sessionId, listener);
    if (Date.now() >= end.at) return over(end.lastWords);
    const heardMore = await changed(Math.min(deadline, end.at));
    if (heardMore || Date.now() < deadline) continue;
    if (Date.now() >= end.calmAt) return over(end.lastWords);
    stopListening(store, sessionId, process.pid, false);
    return timeoutMs === null ? againLine(ids) : undefined;
  }
}

// What the owner did on tickets the session already works on, since it was last told. A session never told
// anything starts after the last agent event of the ticket: to read before the claim journals one.
export function heardSoFar(
  store: Store,
  ticketIds: string[],
  sessionId: string,
  listener = CLAIM_LISTENER,
): Promise<OwnerCheck> {
  return settledCheck(store, ticketIds, null, sessionId, listener.settleMs);
}

// A monitor ends its command with a signal, and a session that dies leaves it without a parent: the
// process says it stopped listening, and the session may start another one.
export function leaveWhenInterrupted(stop: () => void): void {
  const leave = () => {
    stop();
    process.exit(0);
  };
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, leave);
  const parent = process.ppid;
  setInterval(() => process.ppid !== parent && leave(), ORPHAN_CHECK_MS).unref();
}

async function tell(
  store: Store,
  ids: string[],
  session: AgentCaller,
  check: OwnerCheck,
  listener: Listener,
): Promise<void> {
  if (!check.actions.length) return;
  await listener.say(newsLines(store, ids, check.actions).join('\n'));
  markTold(store, ids, session, check, listener.liveSessions());
}

// A comment that may be the first half of a send back is read again shortly, with its status change.
async function settledCheck(
  store: Store,
  ids: string[],
  since: number | null,
  watcher: string,
  settleMs: number,
): Promise<OwnerCheck> {
  const check = checkOwnerActions(store, ids, since, watcher);
  if (!check.unsettled) return check;
  await Bun.sleep(settleMs);
  return checkOwnerActions(store, ids, since, watcher);
}

// Resolves to true once another process committed something, to false at the deadline.
type Changed = (deadline: number) => Promise<boolean>;

// Idle polls cost nothing: the tickets are read again only when the database changed.
function changeWatcher(store: Store, pollMs: number): Changed {
  let version = dataVersion(store);
  return async (deadline) => {
    while (Date.now() < deadline) {
      await Bun.sleep(Math.min(pollMs, deadline - Date.now()));
      const current = dataVersion(store);
      if (current === version) continue;
      version = current;
      return true;
    }
    return false;
  };
}

// When listening ends if nothing more happens (`at`), from when a claim whose time is up ends it (`calmAt`),
// and what it says then.
interface Ending {
  at: number;
  calmAt: number;
  lastWords: string;
}

// Tickets that wait for the owner: half an hour after the last thing that happened on them.
function quietEnd(store: Store, ids: string[], since: string): Ending {
  const last = isWorking(store, ids) ? Infinity : lastActivity(store, ids, since);
  return { at: last + QUIET_MS, calmAt: last + CALM_MS, lastWords: quietLine(ids) };
}

// Every ticket is closed: at once when none was approved, else once the approved ones and the session were
// at rest long enough. A session in the middle of a turn is not at rest.
function afterwordEnd(store: Store, ids: string[], sessionId: string, listener: Listener): Ending {
  const approved = ids.filter((id) => getTicket(store, id).status === 'done');
  if (!approved.length) return { at: 0, calmAt: 0, lastWords: ALL_CLOSED };
  const running = listener.liveSessions().get(sessionId);
  if (running && !isSitting(running)) {
    return { at: Date.now() + BUSY_CHECK_MS, calmAt: Infinity, lastWords: ALL_CLOSED };
  }
  const signs = [lastEventAt(store, approved), running?.updatedAt].flatMap((at) => (at ? [Date.parse(at)] : []));
  const last = Math.max(0, ...signs);
  return { at: last + AFTERWORD_MS, calmAt: last + CALM_MS, lastWords: ALL_CLOSED };
}

// A ticket in doing is being worked on, however long nothing is journaled on it.
function isWorking(store: Store, ids: string[]): boolean {
  return ids.some((id) => getTicket(store, id).status === 'doing');
}

function lastActivity(store: Store, ids: string[], since: string): number {
  return Math.max(Date.parse(since), Date.parse(lastEventAt(store, ids) ?? since));
}

function takenOverLine(ids: string[]): string {
  return `${ids.join(', ')} taken over by another session: stop working on it, leave it out of your next docket claim.`;
}

function quietLine(ids: string[]): string {
  return (
    `Nothing happens on ${ids.join(', ')}, waiting for the owner: listening stops here. ` +
    'Do not start docket claim again until you have work to do on a ticket: the owner resumes you from it.'
  );
}

function againLine(ids: string[]): string {
  return `Not over: start docket claim ${ids.join(' ')} again with the Monitor tool, without commenting. Nothing is repeated.`;
}
