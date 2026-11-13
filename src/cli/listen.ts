import type { AgentCaller } from '../core/context';
import { dataVersion, type Store } from '../core/db';
import { lastEventAt } from '../core/events';
import { listened, startListening, stopListening } from '../core/listeners';
import { readLiveSessions } from '../core/live';
import { checkOwnerActions, takeBack, type OwnerCheck } from '../core/owner-actions';
import { markSeen } from '../core/sessions';
import { artifactLine, indent } from '../core/ticket-text';
import type { OwnerAction, OwnerActionKind } from '../core/types';

const POLL_MS = 2000;
const SETTLE_MS = 1000;
const ORPHAN_CHECK_MS = 5000;
// An agent starts its claim again each time its monitor ends it, a turn that reads its whole context again:
// with nothing happening on its tickets, it stops there.
const QUIET_MS = 2 * 60 * 60_000;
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
// Ends once every ticket is closed, after two hours with nothing happening on them, or at the timeout.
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
    if (!check.open.length) return over(ALL_CLOSED);
    const quietAt = lastActivity(store, ids, since) + QUIET_MS;
    if (Date.now() >= quietAt) return over(quietLine(ids));
    const heardMore = await changed(Math.min(deadline, quietAt));
    if (!heardMore && Date.now() >= deadline) return stopListening(store, sessionId, process.pid, false);
  }
}

// What the owner did on tickets the session already works on, since it was last told. A session never told
// anything starts after the last agent event of the ticket: to read before the claim journals one.
export function heardSoFar(store: Store, ticketIds: string[], sessionId: string): Promise<OwnerCheck> {
  return settledCheck(store, ticketIds, null, sessionId);
}

// The owner's words on a ticket are work for the session: it is taken back as they are passed on.
function tell(store: Store, ids: string[], session: AgentCaller, check: OwnerCheck): void {
  if (!check.actions.length) return;
  takeBack(store, check.actions, session, readLiveSessions());
  say(formatActions(check.actions, store.home));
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
    `Nothing happened on ${ids.join(', ')} for 2 hours: listening stops here. ` +
    'Do not start docket claim again until you have work to do on a ticket: the owner resumes you from it.'
  );
}

// Each action, and what to do about it after the last one of a batch it applies to.
function formatActions(actions: OwnerAction[], home: string): string[] {
  return actions.flatMap((action, index) => {
    const hint = HINTS[action.kind] ?? [];
    const saidLater = actions.slice(index + 1).some((next) => HINTS[next.kind] === hint);
    return saidLater ? actionLines(action, home) : [...actionLines(action, home), ...hint.map(hintLine)];
  });
}

// Told apart from the words of the owner, indented the same way.
function hintLine(hint: string): string {
  return indent(`→ ${hint}`);
}

// "STOIC-7 sent back (review → todo): <comment title>", then the comment body, the note and the
// paths of attached files, indented.
function actionLines(action: OwnerAction, home: string): string[] {
  // Docket merges for approved tickets only: the outcome of the merge tells the approval too.
  if (action.kind === 'merged' || action.kind === 'merge blocked')
    return [`${action.ticketId} approved, ${action.note}`];
  if (action.kind === 'ci failed' || action.kind === 'feedback') return [`${action.ticketId}: ${action.note}`];
  const head = `${action.ticketId} ${actionLabel(action)}`;
  const { comment } = action;
  const texts = [comment?.body.trim() ?? '', action.note].filter(Boolean).flatMap((text) => text.split('\n'));
  const artifacts = (comment?.artifacts ?? []).map((artifact) => artifactLine(artifact, home));
  return [comment ? `${head}: ${comment.title}` : head, ...[...texts, ...artifacts].map(indent)];
}

function actionLabel({ kind, change }: OwnerAction): string {
  if (!change || kind === 'dropped') return kind;
  const transition = `${change.from} → ${change.to}`;
  return kind === 'status' ? `status: ${transition}` : `${kind} (${transition})`;
}

// What an agent does about each kind of action. It is told here, when it happens, rather than in the skill
// every agent reads again at every turn.
const OWNER_WORDS = [
  'The text is an instruction, and the ticket is yours again, in doing: do it, docket done again.',
  'A closed ticket stays closed: docket status <id> doing reopens it. Its PR is merged already: a new branch ' +
    'cut from the up-to-date default branch, and a new PR linked with --pr.',
  'Told to merge a PR yourself: gh pr merge <n> --squash --subject "<PR title> (#<n>)" --delete-branch.',
];
const HINTS: Partial<Record<OwnerActionKind, string[]>> = {
  approved: [
    'Accepted. A PR that Docket has to merge comes next, merged or not: wait for it.',
    'No such PR: stop its preview, pr.sh cleanup <n> (pr skill) for a PR the user merged, or remove its worktree.',
  ],
  merged: [
    'Leave the worktree and run pr.sh cleanup <n> from the main checkout (pr skill). Stop its preview.',
    "Apply the post-merge steps of the repo's CLAUDE.md, if any. Log nothing: the merge is journaled.",
  ],
  'merge blocked': [
    'Never merge it yourself. Run docket fixing <id>, then repair it on the branch of the PR and push: Docket ' +
      'retries within a minute.',
    'A conflict: merge the default branch in. Only the user can lift it: docket comment it once, keep waiting.',
  ],
  'ci failed': [
    'Run docket fixing <id>, then read the failed job (gh run view <run> --log-failed), fix the cause on the ' +
      'branch of the PR and push.',
  ],
  feedback: ['Triage it as the pr skill says for reviews: pr.sh threads <n> lists the unresolved threads.'],
  'sent back': OWNER_WORDS,
  answered: OWNER_WORDS,
  comment: OWNER_WORDS,
  dropped: ['Stop working on it: stop its preview, remove the worktree, keep the branch.'],
};
