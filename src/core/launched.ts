import { nowIso, type Store } from './db';
import { failureDetail, recordJournal } from './stripbay-journal';
import type { AgentLauncher } from './launch';
import { isSitting, type LiveMap, type RunningSession } from './live';
import { hasPendingMerge } from './prs';

// The sessions Stripbay launched itself or resumed, and the end of their life. Claude Code keeps a background
// session in its list for good, long after its ticket is closed: Stripbay removes those it put there once
// nothing is left for them to do. A session the owner started himself and Stripbay never resumed is not
// recorded here, and never removed.

// How long a session and its tickets must have been at rest. An agent told of a merge still has a worktree
// and a preview to clean up: it gets busy within seconds, this leaves it far more.
export const REST_MS = 10 * 60_000;

// A session Stripbay put in the background, at launch or by resuming it: one removed before is back in Claude
// Code's list.
export function recordLaunchedSession(store: Store, sessionId: string, at: string): void {
  store.db.run(
    `INSERT INTO launched_sessions (session_id, launched_at) VALUES (?, ?)
     ON CONFLICT (session_id) DO UPDATE SET removed_at = NULL`,
    [sessionId, at],
  );
}

// Removes from Claude Code the launched sessions whose work is over. One it refuses to remove is added to
// `refused` and left alone from then on: it would refuse again at every try.
export async function removeFinishedSessions(
  store: Store,
  launcher: AgentLauncher,
  live: LiveMap,
  refused: Set<string>,
): Promise<void> {
  for (const sessionId of finishedSessions(store, live)) {
    if (refused.has(sessionId)) continue;
    const ticketId = ticketsOf(store, sessionId)[0];
    try {
      await launcher.remove(sessionId);
      markRemoved(store, sessionId);
      const title = `Removed the finished session ${sessionId}`;
      recordJournal(store, { source: 'cleanup', kind: 'action', title, ticketId });
    } catch (error) {
      refused.add(sessionId);
      const title = `Session ${sessionId} not removed, left alone until the server restarts`;
      recordJournal(store, { source: 'cleanup', kind: 'problem', title, detail: failureDetail(error), ticketId });
    }
  }
}

// The launched sessions still in Claude Code with nothing left to do: every ticket they worked on is closed,
// with no pull request left to merge and nothing journaled for a while, and the session is gone or sits idle
// since as long.
export function finishedSessions(store: Store, live: LiveMap, now: number = Date.now()): string[] {
  const restingSince = new Date(now - REST_MS).toISOString();
  return sessionsOfSettledTickets(store, restingSince).filter(
    (sessionId) =>
      isAtRest(live.get(sessionId), restingSince) &&
      ticketsOf(store, sessionId).every((ticketId) => !hasPendingMerge(store, ticketId)),
  );
}

function sessionsOfSettledTickets(store: Store, restingSince: string): string[] {
  return store.db
    .query<{ session_id: string }, [string]>(
      `SELECT l.session_id FROM launched_sessions l
       WHERE l.removed_at IS NULL AND NOT EXISTS (
         SELECT 1 FROM sessions s JOIN tickets t ON t.id = s.ticket_id
         WHERE s.session_id = l.session_id AND (
           t.status NOT IN ('done', 'dropped')
           OR EXISTS (SELECT 1 FROM events e WHERE e.ticket_id = t.id AND e.created_at >= ?)))
       ORDER BY l.launched_at`,
    )
    .all(restingSince)
    .map((row) => row.session_id);
}

// A session waiting for the owner (a question, a permission prompt) is not at rest.
export function isAtRest(session: RunningSession | undefined, restingSince: string): boolean {
  return !session || (isSitting(session) && session.updatedAt < restingSince);
}

function ticketsOf(store: Store, sessionId: string): string[] {
  return store.db
    .query<{ ticket_id: string }, [string]>('SELECT ticket_id FROM sessions WHERE session_id = ?')
    .all(sessionId)
    .map((row) => row.ticket_id);
}

function markRemoved(store: Store, sessionId: string): void {
  store.db.run('UPDATE launched_sessions SET removed_at = ? WHERE session_id = ?', [nowIso(), sessionId]);
}
