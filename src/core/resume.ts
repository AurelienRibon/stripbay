import { existsSync } from 'node:fs';
import { USER, type Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { DocketError } from './errors';
import { insertEvent } from './events';
import type { AgentLauncher } from './launch';
import { recordLaunchedSession } from './launched';
import type { LiveMap } from './live';
import { getPr, hasPendingMerge, ticketPrs } from './prs';
import { resumeBlocker } from './resume-rules';
import { ticketSession, ticketSessions } from './sessions';
import { getTicket } from './tickets';
import type { Ticket, TicketStatus } from './types';

// Gets a session of the ticket going again, in the background: one that ended, or one that sits there deaf or
// stopped on an API error. Its conversation goes on where it was, on a prompt to listen again and carry on.
// One still running is stopped first: Claude Code would start a copy of it. The ticket stays as it is, the
// claim of the session moves it if it has to.
export async function resumeAgent(
  store: Store,
  launcher: AgentLauncher,
  ref: string,
  sessionId: string,
  readLive: () => LiveMap,
  caller: Caller = USER,
): Promise<Ticket> {
  const ticket = getTicket(store, ref);
  const session = ticketSession(store, ticket.id, sessionId, readLive());
  const name = session.live?.name ?? session.name ?? sessionId;
  const blocker = resumeBlocker({ status: ticket.status, prs: ticketPrs(store, ticket.id) }, session);
  if (blocker) throw new DocketError('conflict', `The session "${name}" ${blocker}`);
  if (!existsSync(session.cwd)) {
    throw new DocketError('conflict', `The folder the session "${name}" worked in is gone: ${session.cwd}`);
  }
  if (session.live?.jobId) await launcher.stop(session.live.jobId);
  await launcher.resume({
    sessionId,
    cwd: session.cwd,
    prompt: resumePrompt(openTickets(store, sessionId, ticket.id)),
  });
  return writeTx(store, () => {
    const at = nowIso();
    insertEvent(store, ticket.id, { kind: 'system', title: `Agent resumed: ${name}` }, caller, at);
    recordLaunchedSession(store, sessionId, at);
    return getTicket(store, ticket.id);
  });
}

// Docket could not merge the pull request: on each of its tickets that no agent listens on, the session that
// worked on it last is to resume, each session once. Its claim tells it why.
export function sessionsToResumeOnBlockedMerge(store: Store, url: string, live: LiveMap): SessionOnTicket[] {
  const picked: SessionOnTicket[] = [];
  for (const { ticketId } of getPr(store, url)?.links ?? []) {
    const sessions = ticketSessions(store, ticketId, live);
    const last = sessions[0];
    if (!last || sessions.some((session) => session.listening)) continue;
    if (!picked.some((each) => each.sessionId === last.sessionId)) picked.push({ ticketId, sessionId: last.sessionId });
  }
  return picked;
}

export interface SessionOnTicket {
  ticketId: string;
  sessionId: string;
}

// A slash command, as at launch: the skill is read again, a long conversation may have lost it. One claim for
// all the tickets of the session: started by the session that already worked on them, it prints only what
// the owner did meanwhile.
export function resumePrompt(ticketIds: string[]): string {
  return (
    `/docket Docket resumed you on ${ticketIds.join(', ')}: you had stopped listening, or your last turn was cut ` +
    `short. Run \`docket claim ${ticketIds.join(' ')}\` with the Monitor tool again, then carry on where you ` +
    'stopped, or keep listening if nothing was left to do.'
  );
}

// The tickets the session worked on that it still listens on, the one it is resumed from first: those not
// closed, and the approved ones Docket still has a pull request of to merge.
function openTickets(store: Store, sessionId: string, first: string): string[] {
  const others = store.db
    .query<{ ticket_id: string; status: TicketStatus }, [string, string]>(
      `SELECT s.ticket_id, t.status FROM sessions s JOIN tickets t ON t.id = s.ticket_id
       WHERE s.session_id = ? AND s.ticket_id != ? AND t.status != 'dropped'
       ORDER BY s.last_seen_at DESC, s.rowid DESC`,
    )
    .all(sessionId, first)
    .filter((row) => row.status !== 'done' || hasPendingMerge(store, row.ticket_id))
    .map((row) => row.ticket_id);
  return [first, ...others];
}
