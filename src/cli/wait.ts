import { callerSessionId, readCaller } from '../core/context';
import { dataVersion, openStore, type Store } from '../core/db';
import { DocketError } from '../core/errors';
import { markSeen } from '../core/sessions';
import { artifactLine, indent } from '../core/ticket-text';
import { getTicket } from '../core/tickets';
import type { OwnerAction, OwnerActionKind, WaitReport } from '../core/types';
import { checkOwnerActions, type OwnerCheck } from '../core/wait';
import { expectPositionals, JSON_OPTION, parseCommand } from './args';
import { toJson } from './format';

const DEFAULT_TIMEOUT_MINUTES = 110; // fits in a 2 hour background task
const POLL_MS = 2000;
const SETTLE_MS = 1000;
const ALL_CLOSED = 'Nothing left to wait for: every ticket is closed.';

// docket wait <id>... [--follow] [--since <eventId>] [--timeout <minutes>]
// Blocks until the owner acts on one of the tickets, prints what he did and exits: run in the background,
// its exit is the event. With --follow it keeps going and prints each action as it comes, until every
// ticket is closed: run under a monitor, each print is the event.
export async function wait(args: string[]): Promise<string | void> {
  const { values, positionals } = parseCommand(args, {
    follow: { type: 'boolean' },
    since: { type: 'string' },
    timeout: { type: 'string' },
    ...JSON_OPTION,
  });
  expectPositionals('wait', positionals, 1, Infinity);
  if (values.follow && values.json) throw new DocketError('invalid', '--follow prints text, not --json');
  const since = values.since === undefined ? null : parseSince(values.since);
  const timeoutMs = parseTimeout(values.timeout, values.follow ? Infinity : DEFAULT_TIMEOUT_MINUTES);
  const store = openStore();
  const ids = [...new Set(positionals.map((ref) => getTicket(store, ref).id))];
  exitQuietlyOnSignals();
  const changed = changeWatcher(store, Date.now() + timeoutMs);
  const watcher = callerSessionId(readCaller());
  if (values.follow) return followOwner(store, ids, since, watcher, changed);
  const report = await waitForOwner(store, ids, since, changed);
  if (watcher && report.actions.length) markSeen(store, ids, watcher, report.since);
  return values.json ? toJson(report) : formatWaitReport(report, store.home);
}

async function waitForOwner(store: Store, ids: string[], since: number | null, changed: Changed): Promise<WaitReport> {
  let check = await settledCheck(store, ids, since);
  while (!check.actions.length && check.open.length && (await changed())) {
    check = await settledCheck(store, ids, since);
  }
  return toReport(check);
}

// Each batch of actions is printed at once, so a monitor delivers it as one notification. What was printed
// is remembered for the session: a watch started again after its monitor expired repeats nothing, and the
// owner sees his words reached it.
async function followOwner(
  store: Store,
  ids: string[],
  since: number | null,
  watcher: string | null,
  changed: Changed,
): Promise<string | void> {
  let cursor = since;
  do {
    const check = await settledCheck(store, ids, cursor, watcher);
    if (check.actions.length) {
      process.stdout.write(`${formatActions(check.actions, store.home).join('\n')}\n`);
      if (watcher) markSeen(store, ids, watcher, check.since);
    }
    if (!check.open.length) return ALL_CLOSED;
    cursor = check.since;
  } while (await changed());
}

// A comment that may be the first half of a send back is read again shortly, with its status change.
async function settledCheck(
  store: Store,
  ids: string[],
  since: number | null,
  watcher: string | null = null,
): Promise<OwnerCheck> {
  const check = checkOwnerActions(store, ids, since, watcher);
  if (!check.unsettled) return check;
  await Bun.sleep(SETTLE_MS);
  return checkOwnerActions(store, ids, since, watcher);
}

// Resolves to true once another process committed something, to false at the deadline.
type Changed = () => Promise<boolean>;

// Idle polls cost nothing: the tickets are read again only when the database changed.
function changeWatcher(store: Store, deadline: number): Changed {
  let version = dataVersion(store);
  return async () => {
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

function toReport({ actions, open, closed, since }: OwnerCheck): WaitReport {
  const relaunch = open.length ? ['docket wait', ...open, '--since', String(since)].join(' ') : null;
  return { actions, open, closed, since, relaunch, timedOut: !actions.length && open.length > 0 };
}

function formatWaitReport(report: WaitReport, home: string): string {
  const lines = formatActions(report.actions, home);
  if (report.closed.length) {
    const closed = report.closed.map(({ id, status }) => `${id} (${status})`).join(', ');
    lines.push(`Already closed, nothing new: ${closed}`);
  }
  if (report.timedOut) lines.push('No owner action yet.');
  else if (report.open.length) lines.push(`Still open: ${report.open.join(' ')}`);
  lines.push(report.relaunch ? `Relaunch: ${report.relaunch}` : ALL_CLOSED);
  return lines.join('\n');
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

function parseSince(value: string): number {
  if (!/^\d+$/.test(value)) throw new DocketError('invalid', `--since expects an event id, got "${value}"`);
  return Number(value);
}

function parseTimeout(value: string | undefined, fallbackMinutes: number): number {
  if (value === undefined) return fallbackMinutes * 60_000;
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes <= 0) {
    throw new DocketError('invalid', `--timeout expects a number of minutes, got "${value}"`);
  }
  return minutes * 60_000;
}

// Background tasks are stopped with a signal: leave without a trace.
function exitQuietlyOnSignals(): void {
  process.on('SIGTERM', () => process.exit(0));
  process.on('SIGINT', () => process.exit(0));
}

// What an agent does about each kind of action. It is told here, when it happens, rather than in the skill
// every agent reads again at every turn.
const OWNER_WORDS = [
  'The text is an instruction: docket claim <id>, do it, docket done again.',
  'Its PR is merged already: a new branch cut from the up-to-date default branch, and a new PR linked with --pr.',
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
    'Never merge it yourself. Repair it on the branch of the PR and push: Docket retries within a minute.',
    'A conflict: merge the default branch in. Only the user can lift it: docket comment it once, keep waiting.',
  ],
  'ci failed': [
    'Read the failed job (gh run view <run> --log-failed), fix the cause on the branch of the PR and push.',
  ],
  feedback: ['Triage it as the pr skill says for reviews: pr.sh threads <n> lists the unresolved threads.'],
  'sent back': OWNER_WORDS,
  answered: OWNER_WORDS,
  comment: OWNER_WORDS,
  dropped: ['Stop working on it: stop its preview, remove the worktree, keep the branch.'],
};
