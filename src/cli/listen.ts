import type { AgentCaller } from '../core/context';
import { dataVersion, type Store } from '../core/db';
import { lastEventAt } from '../core/events';
import { listened, startListening, stopListening } from '../core/listeners';
import { IDLE, readLiveSessions } from '../core/live';
import { checkOwnerActions, takeBack, type OwnerCheck } from '../core/owner-actions';
import { splitNewsBody } from '../core/pr-rules';
import { noteFixing } from '../core/prs';
import { markSeen } from '../core/sessions';
import { artifactLine, indent } from '../core/ticket-text';
import { getTicket } from '../core/tickets';
import type { OwnerAction, OwnerActionKind, TicketEvent, TicketStatus } from '../core/types';

const POLL_MS = 2000;
const SETTLE_MS = 1000;
const ORPHAN_CHECK_MS = 5000;
// An agent starts its claim again each time its monitor ends it, a turn that reads its whole context again:
// once all its tickets wait for the owner and nothing happens on them, it stops there.
const QUIET_MS = 30 * 60_000;
// An approved ticket may still get a word from the owner (deploy it, check it runs): listening goes on until
// nothing happened on it, and its session sat idle, for this long. Longer than the rest after which Docket
// removes a session it launched (REST_MS, launched.ts): that one goes first and its claim with it, rather than
// the claim ending and waking the agent up for a turn about nothing.
export const AFTERWORD_MS = 15 * 60_000;
// A session in the middle of a turn is looked at again this often.
const BUSY_CHECK_MS = 60_000;
const ALL_CLOSED = 'Nothing left to listen for: every ticket is closed.';

// What an agent's claim listens with: when the session started listening (`since`), what the owner did before
// this claim (`heard`), and how long it runs at most.
export interface Listening {
  since: string;
  heard: OwnerCheck;
  timeoutMs: number;
}

// The second half of `docket claim` for an agent: stays open and prints what the owner does on the tickets,
// and what Docket journals of their pull requests, as it comes. Each batch is printed at once, so a monitor
// delivers it as one notification. What was printed is remembered for the session: a claim started again
// repeats nothing, and the owner sees his words reached it.
// Ends once every ticket is closed and the owner had the time to add a word to the approved ones, after half
// an hour with nothing happening on tickets that all wait for the owner, or at the timeout.
export async function listen(
  store: Store,
  ticketIds: string[],
  session: AgentCaller,
  { since, heard, timeoutMs }: Listening,
): Promise<string | void> {
  const { sessionId } = session;
  startListening(store, ticketIds, sessionId, process.pid, since);
  leaveWhenInterrupted(() => stopListening(store, sessionId, process.pid, false));
  const over = (lastWords: string) => {
    stopListening(store, sessionId, process.pid, true);
    return lastWords;
  };
  const changed = changeWatcher(store);
  const deadline = Date.now() + timeoutMs;
  let ids = ticketIds;
  let check = heard;
  for (;;) {
    tell(store, ids, session, check);
    const { kept, takenOver } = listened(store, ids, sessionId, process.pid);
    if (takenOver.length) say([takenOverLine(takenOver)]);
    ids = kept;
    if (!ids.length) return;
    check = await settledCheck(store, ids, check.since, sessionId);
    if (check.actions.length) continue;
    const end = check.open.length ? quietEnd(store, ids, since) : afterwordEnd(store, ids, sessionId);
    if (Date.now() >= end.at) return over(end.lastWords);
    const heardMore = await changed(Math.min(deadline, end.at));
    if (!heardMore && Date.now() >= deadline) return stopListening(store, sessionId, process.pid, false);
  }
}

// What the owner did on tickets the session already works on, since it was last told. A session never told
// anything starts after the last agent event of the ticket: to read before the claim journals one.
export function heardSoFar(store: Store, ticketIds: string[], sessionId: string): Promise<OwnerCheck> {
  return settledCheck(store, ticketIds, null, sessionId);
}

// The owner's words on a ticket are work for the session: it is taken back as they are passed on. So is a
// pull request to repair: the owner sees the agent on it.
function tell(store: Store, ids: string[], session: AgentCaller, check: OwnerCheck): void {
  if (!check.actions.length) return;
  takeBack(store, check.actions, session, readLiveSessions());
  say(formatActions(check.actions, store.home, closedTickets(store, ids)));
  const toRepair = check.actions.filter((action) => REPAIRS.has(action.kind)).map((action) => action.ticketId);
  for (const id of new Set(toRepair)) noteFixing(store, id, session);
  markSeen(store, ids, session.sessionId, check.since);
}

// A comment that may be the first half of a send back is read again shortly, with its status change.
async function settledCheck(store: Store, ids: string[], since: number | null, watcher: string): Promise<OwnerCheck> {
  const check = checkOwnerActions(store, ids, since, watcher);
  if (!check.unsettled) return check;
  await Bun.sleep(SETTLE_MS);
  return checkOwnerActions(store, ids, since, watcher);
}

// Resolves to true once another process committed something, to false at the deadline.
type Changed = (deadline: number) => Promise<boolean>;

// Idle polls cost nothing: the tickets are read again only when the database changed.
function changeWatcher(store: Store): Changed {
  let version = dataVersion(store);
  return async (deadline) => {
    while (Date.now() < deadline) {
      await Bun.sleep(Math.min(POLL_MS, deadline - Date.now()));
      const current = dataVersion(store);
      if (current === version) continue;
      version = current;
      return true;
    }
    return false;
  };
}

// When listening ends if nothing more happens, and what it says then.
interface Ending {
  at: number;
  lastWords: string;
}

// Tickets that wait for the owner: half an hour after the last thing that happened on them.
function quietEnd(store: Store, ids: string[], since: string): Ending {
  const at = isWorking(store, ids) ? Infinity : lastActivity(store, ids, since) + QUIET_MS;
  return { at, lastWords: quietLine(ids) };
}

// Every ticket is closed: at once when none was approved, else once the approved ones and the session were
// at rest long enough. A session in the middle of a turn is not at rest.
function afterwordEnd(store: Store, ids: string[], sessionId: string): Ending {
  const approved = ids.filter((id) => getTicket(store, id).status === 'done');
  if (!approved.length) return { at: 0, lastWords: ALL_CLOSED };
  const running = readLiveSessions().get(sessionId);
  if (running && running.status !== IDLE) return { at: Date.now() + BUSY_CHECK_MS, lastWords: ALL_CLOSED };
  const signs = [lastEventAt(store, approved), running?.updatedAt].flatMap((at) => (at ? [Date.parse(at)] : []));
  return { at: Math.max(0, ...signs) + AFTERWORD_MS, lastWords: ALL_CLOSED };
}

function closedTickets(store: Store, ids: string[]): Set<string> {
  return new Set(ids.filter((id) => CLOSED.has(getTicket(store, id).status)));
}

// A ticket in doing is being worked on, however long nothing is journaled on it.
function isWorking(store: Store, ids: string[]): boolean {
  return ids.some((id) => getTicket(store, id).status === 'doing');
}

function lastActivity(store: Store, ids: string[], since: string): number {
  return Math.max(Date.parse(since), Date.parse(lastEventAt(store, ids) ?? since));
}

// A monitor ends its command with a signal, and a session that dies leaves it without a parent: the
// process says it stopped listening, and the session may start another one.
function leaveWhenInterrupted(stop: () => void): void {
  const leave = () => {
    stop();
    process.exit(0);
  };
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, leave);
  const parent = process.ppid;
  setInterval(() => process.ppid !== parent && leave(), ORPHAN_CHECK_MS).unref();
}

function say(lines: string[]): void {
  process.stdout.write(`${lines.join('\n')}\n`);
}

function takenOverLine(ids: string[]): string {
  return `${ids.join(', ')} taken over by another session: stop working on it, leave it out of your next docket claim.`;
}

function quietLine(ids: string[]): string {
  return (
    `Nothing happened on ${ids.join(', ')} for 30 minutes: listening stops here. ` +
    'Do not start docket claim again until you have work to do on a ticket: the owner resumes you from it.'
  );
}

// Each action, and what to do about it after the last one of a batch it applies to. `closed`: the tickets
// that are done or dropped now.
function formatActions(actions: OwnerAction[], home: string, closed: ReadonlySet<string>): string[] {
  return actions.flatMap((action, index) => {
    const hint = hintsOf(action, closed);
    const saidLater = actions.slice(index + 1).some((next) => hintsOf(next, closed) === hint);
    return saidLater ? actionLines(action, home) : [...actionLines(action, home), ...hint.map(hintLine)];
  });
}

// The owner's words on a ticket he approved are not the instruction they are on an open one: the agent
// judges whether they reopen it.
function hintsOf(action: OwnerAction, closed: ReadonlySet<string>): string[] {
  if (action.kind === 'approved' && (action.comment || action.note)) return APPROVED_WITH_WORDS;
  if (action.kind === 'comment' && closed.has(action.ticketId)) return WORDS_ON_CLOSED;
  return HINTS[action.kind] ?? NO_HINT;
}

// Told apart from the words of the owner, indented the same way.
export function hintLine(hint: string): string {
  return indent(`→ ${hint}`);
}

// "STOIC-7 sent back (review → todo): <comment title>", then the comment body, the note and the
// paths of attached files, indented.
function actionLines(action: OwnerAction, home: string): string[] {
  if (action.journaled) return journaledLines(action, action.journaled, home);
  if (action.kind === 'requested') return [`${action.ticketId} requested for you: ${action.note}`];
  if (ENDED.has(action.kind)) return endedLines(action, home);
  const head = `${action.ticketId} ${actionLabel(action)}`;
  const { comment } = action;
  const texts = [comment?.body.trim() ?? '', action.note].filter(Boolean).flatMap((text) => text.split('\n'));
  const artifacts = (comment?.artifacts ?? []).map((artifact) => artifactLine(artifact, home));
  return [comment ? `${head}: ${comment.title}` : head, ...[...texts, ...artifacts].map(indent)];
}

// What Docket journaled of a pull request: one line, then what was written on GitHub, whole, and the files
// Docket attached, indented.
function journaledLines(action: OwnerAction, event: TicketEvent, home: string): string[] {
  // Docket merges for approved tickets only: the outcome of the merge tells the approval too.
  const approved = action.kind === 'merged' || action.kind === 'merge blocked';
  const head = `${action.ticketId}${approved ? ' approved, ' : ': '}${action.note}`;
  const { text } = splitNewsBody(event.body);
  const artifacts = event.artifacts.map((artifact) => artifactLine(artifact, home));
  return [head, ...[...(text ? text.split('\n') : []), ...artifacts].map(indent)];
}

// How the owner ends a request: handled, or with his verdict on a call auto mode refused.
const ENDED: ReadonlySet<OwnerActionKind> = new Set(['handled', 'allowed', 'refused']);

// "STOIC-7 request handled: <its title>", then what the owner wrote about it and the paths of his files, indented.
function endedLines({ ticketId, kind, comment, note }: OwnerAction, home: string): string[] {
  const words = comment ? [comment.title, ...comment.body.trim().split('\n')].filter(Boolean) : [];
  const artifacts = (comment?.artifacts ?? []).map((artifact) => artifactLine(artifact, home));
  return [`${ticketId} request ${kind}: ${note}`, ...[...words, ...artifacts].map(indent)];
}

function actionLabel({ kind, change }: OwnerAction): string {
  if (!change || kind === 'dropped') return kind;
  const transition = `${change.from} → ${change.to}`;
  return kind === 'status' ? `status: ${transition}` : `${kind} (${transition})`;
}

// What Docket tells the owner an agent is repairing, as soon as the agent is told.
const REPAIRS: ReadonlySet<OwnerActionKind> = new Set(['ci failed', 'merge blocked']);

// What an agent does about each kind of action. It is told here, when it happens, rather than in the skill
// every agent reads again at every turn.
const CLOSED: ReadonlySet<TicketStatus> = new Set(['done', 'dropped']);
const NO_HINT: string[] = [];
const MERGE_YOURSELF =
  'Told to merge a PR yourself: gh pr merge <n> --squash --subject "<PR title> (#<n>)" --delete-branch.';
const OWNER_WORDS = [
  'The text is an instruction, and the ticket is yours again, in doing: do it, docket done again.',
  MERGE_YOURSELF,
];
const TIDIED = 'Docket removes the worktree and the branches of a merged PR by itself';
const APPROVED = [
  'Accepted. A PR that Docket has to merge comes next, merged or not: wait for it.',
  `No such PR: stop its preview. ${TIDIED}: remove your worktree only if it never had a PR.`,
];
// Whatever the owner asks on a closed ticket, he learns it is over from the ticket: it goes back to doing, then to
// review with a new summary. Only words that ask nothing leave it where it is.
const MORE_TO_DO = [
  'He asks for anything (a deploy, a check, a message to draft, a folder to open, an answer): docket status ' +
    '<id> doing before you start, do it, then docket done <id> with a new summary, so he knows it is over. ' +
    'Code to change: on a new branch cut from the up-to-date default branch, docket done opens its PR.',
  'He asks for nothing (thanks, goodbye, a fact to note): leave the ticket as it is.',
];
const APPROVED_WITH_WORDS = [
  ...APPROVED,
  'What he wrote with the approval is for you to do next, once that PR is merged.',
  ...MORE_TO_DO,
];
const WORDS_ON_CLOSED = [
  'The ticket is closed and his words are still for you, once Docket has merged its PR if it has not yet.',
  ...MORE_TO_DO,
  MERGE_YOURSELF,
];
const HINTS: Partial<Record<OwnerActionKind, string[]>> = {
  approved: APPROVED,
  merged: [
    `Stop its preview. ${TIDIED}: leave them.`,
    "Apply the post-merge steps of the repo's CLAUDE.md, if any. Log nothing: the merge is journaled.",
  ],
  'merge blocked': [
    'Never merge it yourself. Repair it on the branch of the PR and push: Docket retries within a minute.',
    'A conflict: merge the default branch in. Only the user can lift it: docket comment it once, keep waiting.',
  ],
  'ci failed': [
    'The end of the log of each failed job is attached. Fix the cause on the branch of the PR and push.',
    'A job that only reports another failure: skip it. A flake unrelated to your diff: gh run rerun <run> ' +
      '--failed once, docket blocked if it fails again.',
  ],
  conflict: ['Merge the default branch into the branch of the PR, resolve and push.'],
  feedback: [
    'Each point is a hypothesis: check it against the code. Fix what is right the simplest way, decline ' +
      'hypothetical edge cases and speculative abstractions. Commit and push.',
    'Then docket resolve <thread>... "<two sentences at most, in English: what you did, or why not>": Docket ' +
      'signs the reply, gives none to a bot, and resolves the threads.',
    'A real design disagreement with a colleague: leave the thread open, docket blocked asks the owner.',
  ],
  'sent back': OWNER_WORDS,
  answered: OWNER_WORDS,
  handled: [
    'The owner did what you requested, or says why not: take it into account and carry on.',
    'It changes work you already handed over: docket status <id> doing, then docket done again.',
  ],
  requested: [
    'Auto mode refused you that call, and Docket asked the owner to allow it: no docket request of your own.',
    'Carry on with the rest. His verdict comes here: never make the call another way in the meantime.',
  ],
  allowed: [
    'The owner allowed it in Docket: make the very same call again, unchanged.',
    'A hook of Docket lets it through for your session on this ticket, whatever auto mode said of it before.',
  ],
  refused: ['Do not make that call, nor a variant of it. Go on without it, or docket blocked if you cannot.'],
  comment: OWNER_WORDS,
  dropped: [
    'Stop working on it and stop its preview. Docket removes the worktree of its closed PR and keeps the ' +
      'branch: remove your worktree only if it never had a PR.',
  ],
};
