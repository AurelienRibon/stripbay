import { stripbayPort } from '../core/config';
import type { AgentCaller } from '../core/context';
import { dataVersion, type Store } from '../core/db';
import { lastEventAt } from '../core/events';
import { listened, startListening, stopListening } from '../core/listeners';
import { isSitting, readLiveSessions, type LiveMap } from '../core/live';
import { checkOwnerActions, keepStart, takeBack, type OwnerCheck } from '../core/owner-actions';
import { markTold, newsLines } from '../core/owner-news';
import { wordsWay } from '../core/resume';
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
// nothing happened on it, and its session sat idle, for this long. Longer than the rest after which Stripbay
// removes a session it launched (REST_MS, launched.ts): that one goes first and its claim with it, rather than
// the claim ending and waking the agent up for a turn about nothing.
export const AFTERWORD_MS = 15 * 60_000;
// A session in the middle of a turn is looked at again this often.
const BUSY_CHECK_MS = 60_000;
const ALL_CLOSED = 'Nothing left to listen for: every ticket is closed.';
// Stopping a session and resuming it takes Claude Code seconds, a long conversation a few more.
const BRING_TIMEOUT_MS = 60_000;

// How a claim listens: how often it looks for changes, how long a comment that may be the first half of a send
// back waits for its status change, how often it looks whether the turn of its session is over while it holds an
// answer for it, how long it lives without a timeout, how it speaks to its monitor, where it reads the Claude Code
// sessions running now, and how it hands the owner's words to the server, which brings them to the session as his
// own message (true once it does).
export interface Listener {
  pollMs: number;
  settleMs: number;
  holdMs: number;
  lifeMs: number;
  say: (text: string) => Promise<void>;
  liveSessions: () => LiveMap;
  bring: (ticketId: string, sessionId: string) => Promise<boolean>;
}

export const CLAIM_LISTENER: Listener = {
  pollMs: 2000,
  settleMs: 1000,
  holdMs: 5000,
  lifeMs: LIFE_MS,
  say: tellMonitor,
  liveSessions: () => readLiveSessions(),
  bring: bringWords,
};

// What an agent's claim listens with: when the session started listening (`since`), what the owner did before
// this claim (`heard`), and how long it runs at most. Null: its own life, after which it says whether to start
// it again.
export interface Listening {
  since: string;
  heard: OwnerCheck;
  timeoutMs: number | null;
}

// The second half of `stripbay claim` for an agent: stays open and prints what the owner does on the tickets,
// and what Stripbay journals of their pull requests, as it comes. Each batch is printed at once, so a monitor
// delivers it as one notification. What was printed is remembered for the session: a claim started again
// repeats nothing, and the owner sees his words reached it. His words reach a session sitting in the background as
// his own message instead: the server stops it, this claim with it, and resumes it with them.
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
  keepStart(store, ticketIds, sessionId);
  const over = (lastWords: string) => {
    stopListening(store, sessionId, process.pid, true);
    return lastWords;
  };
  const changed = changeWatcher(store, listener.pollMs);
  const startedAt = new Date().toISOString();
  const deadline = Date.now() + (timeoutMs ?? listener.lifeMs);
  const notOver = () => (timeoutMs === null ? notOverLines(store, ids, sessionId, startedAt, listener) : undefined);
  let ids = ticketIds;
  let check = heard;
  for (;;) {
    const held = await tell(store, ids, session, check, listener);
    const { kept, takenOver } = listened(store, ids, sessionId, process.pid);
    if (takenOver.length) await listener.say(takenOverLine(takenOver));
    ids = kept;
    if (!ids.length) return;
    // Words held back are read again from what the session was last told, with what came since.
    check = await settledCheck(store, ids, held ? null : check.since, sessionId, listener.settleMs);
    if (held) {
      await changed(Math.min(deadline, Date.now() + listener.holdMs));
      if (Date.now() < deadline) continue;
      stopListening(store, sessionId, process.pid, false);
      return notOver();
    }
    if (check.actions.length) continue;
    const end = check.open.length ? quietEnd(store, ids, since) : afterwordEnd(store, ids, sessionId, listener);
    if (Date.now() >= end.at) return over(end.lastWords);
    const heardMore = await changed(Math.min(deadline, end.at));
    if (heardMore || Date.now() < deadline) continue;
    if (Date.now() >= end.calmAt) return over(end.lastWords);
    stopListening(store, sessionId, process.pid, false);
    return notOver();
  }
}

// What the owner did on tickets the session already works on, since it was last told. A session never told
// anything starts after the last agent event of the ticket, kept as told: to read before the claim journals one.
export function heardSoFar(
  store: Store,
  ticketIds: string[],
  sessionId: string,
  listener = CLAIM_LISTENER,
): Promise<OwnerCheck> {
  keepStart(store, ticketIds, sessionId);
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

// Tells the session what the owner did, or has the server bring it his words as his own message. Returns true when
// they wait for the end of its turn: the tickets they are work on are taken back meanwhile, as when told.
async function tell(
  store: Store,
  ids: string[],
  session: AgentCaller,
  check: OwnerCheck,
  listener: Listener,
): Promise<boolean> {
  if (!check.actions.length) return false;
  const live = listener.liveSessions();
  const way = wordsWay(check.actions, live.get(session.sessionId));
  if (way === 'later') {
    takeBack(store, check.actions, session, live);
    return true;
  }
  const worded = check.actions.find((action) => action.comment !== null)?.ticketId;
  if (way === 'message' && worded && (await listener.bring(worded, session.sessionId))) return false;
  await listener.say(newsLines(store, ids, check.actions).join('\n'));
  markTold(store, ids, session, check, listener.liveSessions());
  return false;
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
  return `${ids.join(', ')} taken over by another session: stop working on it, leave it out of your next stripbay claim.`;
}

function quietLine(ids: string[]): string {
  return (
    `Nothing happens on ${ids.join(', ')}, waiting for the owner: listening stops here. ` +
    'Do not start stripbay claim again until you have work to do on a ticket: the owner resumes you from it.'
  );
}

// What a claim says when its own time is up with work going on: to start it again, and to ask the owner first when
// the session may be waiting for him without a word in Stripbay.
function notOverLines(store: Store, ids: string[], sessionId: string, startedAt: string, listener: Listener): string {
  const silent = silentlyWaiting(store, ids, sessionId, startedAt, listener);
  return [...(silent.length ? [silentLine(silent)] : []), againLine(ids)].join('\n');
}

// Tickets in doing that nothing happened on during this claim, while the turn of its session is over: the agent
// may wait for an answer it asked only in its conversation, which the owner may not be watching.
function silentlyWaiting(
  store: Store,
  ids: string[],
  sessionId: string,
  startedAt: string,
  listener: Listener,
): string[] {
  const running = listener.liveSessions().get(sessionId);
  if (!running || !isSitting(running)) return [];
  return ids.filter((id) => getTicket(store, id).status === 'doing' && (lastEventAt(store, [id]) ?? '') < startedAt);
}

function silentLine(ids: string[]): string {
  return (
    `Your turn is over and nothing happened on ${ids.join(', ')}, in doing, during this claim. Waiting for the ` +
    'owner? Ask him with stripbay blocked first, even in a terminal: he may not be watching it.'
  );
}

function againLine(ids: string[]): string {
  return `Not over: start stripbay claim ${ids.join(' ')} again with the Monitor tool, without commenting. Nothing is repeated.`;
}

// Asks the server to bring the owner's words to the session as his own message: it stops the session, this claim
// with it, before it answers. False when it does not (no server, a session it will not stop): the claim tells them.
async function bringWords(ticketId: string, sessionId: string): Promise<boolean> {
  const path = `/api/tickets/${encodeURIComponent(ticketId)}/sessions/${encodeURIComponent(sessionId)}/words`;
  try {
    const signal = AbortSignal.timeout(BRING_TIMEOUT_MS);
    return (await fetch(`http://127.0.0.1:${stripbayPort()}${path}`, { method: 'POST', signal })).ok;
  } catch {
    return false;
  }
}
