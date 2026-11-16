import type { Store } from '../core/db';
import type { LiveMap, RunningSession } from '../core/live';
import { stalledSessions, type StalledSession } from '../core/stalled';
import type { ChangeHub } from './changes';
import { stalledNotice, type Notifier } from './notify';

// What Claude Code reports for a session working on a turn: whether it will answer is not known yet.
const BUSY = 'busy';

// A session that stops on an API error writes nothing in the database: the pages are told whenever the
// stalled sessions change, so its dot turns red within seconds, and the owner is notified. Returns how to stop.
export function watchStalled(
  store: Store,
  changes: ChangeHub,
  live: () => LiveMap,
  notify: Notifier | null,
  onRun: () => void = () => {},
  intervalMs = STALLED_EVERY_MS,
): () => void {
  const check = stalledCheck(store, changes, live, notify);
  const timer = setInterval(() => {
    check();
    onRun();
  }, intervalMs);
  return () => clearInterval(timer);
}

export const STALLED_EVERY_MS = 5000;

// One look at the running sessions. The owner is notified once for a session stopped on a ticket, and again
// only after it answered in between: during an outage, each event that wakes it up fails the same way. Those
// already stopped when the server starts are not news.
export function stalledCheck(
  store: Store,
  changes: ChangeHub,
  live: () => LiveMap,
  notify: Notifier | null,
): () => void {
  const first = stalledSessions(store, live());
  let known = signature(first);
  const told = new Set(first.map((session) => session.sessionId));
  return () => {
    const sessions = live();
    const stalled = stalledSessions(store, sessions);
    for (const sessionId of told) if (isBack(sessions.get(sessionId))) told.delete(sessionId);
    for (const session of stalled.filter((each) => !told.has(each.sessionId))) {
      told.add(session.sessionId);
      if (session.ticket) notify?.(stalledNotice(session.ticket));
    }
    if (signature(stalled) === known) return;
    known = signature(stalled);
    changes.notify();
  };
}

// Gone, or at rest after an answer of the model.
function isBack(session: RunningSession | undefined): boolean {
  return !session || (session.apiError === null && session.status !== BUSY);
}

function signature(stalled: StalledSession[]): string {
  return stalled.map((session) => `${session.sessionId}@${session.apiError.at}`).join(' ');
}
