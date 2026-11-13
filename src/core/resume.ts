import { existsSync } from 'node:fs';
import { USER } from './context';
import { nowIso, writeTx, type Store } from './db';
import { DocketError } from './errors';
import { insertEvent } from './events';
import type { AgentLauncher } from './launch';
import { recordLaunchedSession } from './launched';
import type { LiveMap } from './live';
import { resumeBlocker } from './resume-rules';
import { ticketSession } from './sessions';
import { getTicket } from './tickets';
import type { Ticket } from './types';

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
): Promise<Ticket> {
  const ticket = getTicket(store, ref);
  const session = ticketSession(store, ticket.id, sessionId, readLive());
  const name = session.live?.name ?? session.name ?? sessionId;
  const blocker = resumeBlocker(ticket.status, session);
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
    insertEvent(store, ticket.id, { kind: 'system', title: `Agent resumed: ${name}` }, USER, at);
    recordLaunchedSession(store, sessionId, at);
    return getTicket(store, ticket.id);
  });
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

// The open tickets the session worked on, the one it is resumed from first.
function openTickets(store: Store, sessionId: string, first: string): string[] {
  const others = store.db
    .query<{ ticket_id: string }, [string, string]>(
      `SELECT s.ticket_id FROM sessions s JOIN tickets t ON t.id = s.ticket_id
       WHERE s.session_id = ? AND s.ticket_id != ? AND t.status NOT IN ('done', 'dropped')
       ORDER BY s.last_seen_at DESC, s.rowid DESC`,
    )
    .all(sessionId, first)
    .map((row) => row.ticket_id);
  return [first, ...others];
}
