import { dataVersion, openStore, type Store } from '../core/db';
import { DocketError } from '../core/errors';
import { getTicket } from '../core/tickets';
import type { OwnerAction, WaitReport } from '../core/types';
import { checkOwnerActions, type OwnerCheck } from '../core/wait';
import { expectPositionals, JSON_OPTION, parseCommand } from './args';
import { artifactLine, indent, toJson } from './format';

const DEFAULT_TIMEOUT_MINUTES = 110; // fits in a 2 hour background task
const POLL_MS = 2000;
const SETTLE_MS = 1000;
const MERGE_BLOCKED_HINT = 'Fix it on the branch of the PR and push: Docket merges the PR once it is ready.';

// docket wait <id>... [--since <eventId>] [--timeout <minutes>]: blocks until the owner acts on one of the
// tickets, prints what he did and exits. Meant to run in the background: its exit is the event.
export async function wait(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, {
    since: { type: 'string' },
    timeout: { type: 'string' },
    ...JSON_OPTION,
  });
  expectPositionals('wait', positionals, 1, Infinity);
  const since = values.since === undefined ? null : parseSince(values.since);
  const timeoutMs = parseTimeout(values.timeout);
  const store = openStore();
  const ids = [...new Set(positionals.map((ref) => getTicket(store, ref).id))];
  exitQuietlyOnSignals();
  const report = await waitForOwner(store, ids, since, timeoutMs);
  return values.json ? toJson(report) : formatWaitReport(report, store.home);
}

// Reads the tickets again only when another process committed something, so idle polls cost nothing.
async function waitForOwner(store: Store, ids: string[], since: number | null, timeoutMs: number): Promise<WaitReport> {
  const deadline = Date.now() + timeoutMs;
  let version = dataVersion(store);
  let check = checkOwnerActions(store, ids, since);
  while (!check.actions.length && check.open.length && Date.now() < deadline) {
    await Bun.sleep(Math.min(POLL_MS, deadline - Date.now()));
    const current = dataVersion(store);
    if (current === version) continue;
    version = current;
    check = checkOwnerActions(store, ids, since);
  }
  if (check.unsettled) {
    await Bun.sleep(SETTLE_MS);
    check = checkOwnerActions(store, ids, since);
  }
  return toReport(check);
}

function toReport({ actions, open, closed, since }: OwnerCheck): WaitReport {
  const relaunch = open.length ? ['docket wait', ...open, '--since', String(since)].join(' ') : null;
  return { actions, open, closed, since, relaunch, timedOut: !actions.length && open.length > 0 };
}

function formatWaitReport(report: WaitReport, home: string): string {
  const lines = report.actions.flatMap((action) => actionLines(action, home));
  if (report.closed.length) {
    const closed = report.closed.map(({ id, status }) => `${id} (${status})`).join(', ');
    lines.push(`Already closed, nothing new: ${closed}`);
  }
  if (report.timedOut) lines.push('No owner action yet.');
  else if (report.open.length) lines.push(`Still open: ${report.open.join(' ')}`);
  lines.push(report.relaunch ? `Relaunch: ${report.relaunch}` : 'Nothing left to wait for: every ticket is closed.');
  return lines.join('\n');
}

// "STOIC-7 sent back (review → todo): <comment title>", then the comment body, the note and the
// paths of attached files, indented.
function actionLines(action: OwnerAction, home: string): string[] {
  if (action.kind === 'merged') return [`${action.ticketId}: ${action.note}`];
  if (action.kind === 'merge blocked') return [`${action.ticketId}: ${action.note}`, indent(MERGE_BLOCKED_HINT)];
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

function parseTimeout(value: string | undefined): number {
  const minutes = value === undefined ? DEFAULT_TIMEOUT_MINUTES : Number(value);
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
