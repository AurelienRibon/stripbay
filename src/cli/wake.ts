import { readCaller, type AgentCaller } from '../core/context';
import { openStore } from '../core/db';
import { StripbayError } from '../core/errors';
import { eventRef } from '../core/event-refs';
import { readLiveSessions } from '../core/live';
import { sessionName, sessionToWake, type PeerWake } from '../core/resume';
import { getTicket } from '../core/tickets';
import type { TicketEvent } from '../core/types';
import { checkServerUp, postToServer } from './server-call';

// Resuming an agent stops it first when it runs, then starts Claude Code: a few seconds.
const WAKE_TIMEOUT_MS = 60_000;

// The agent `stripbay comment --wake` is about to wake, and who wakes it.
export interface PlannedWake {
  by: AgentCaller;
  agent: string; // its name
}

// Everything that would refuse the wake, checked before the comment is written: the caller is a session, the
// ticket has an agent it may wake, and the server, which resumes agents, answers.
export async function planWake(id: string): Promise<PlannedWake> {
  const store = openStore();
  const live = readLiveSessions();
  const by = readCaller(live);
  if (by.author !== 'agent') {
    throw new StripbayError('invalid', '--wake is for sessions: the owner wakes an agent from the web UI');
  }
  const session = sessionToWake(store, getTicket(store, id), by.sessionId, live);
  await checkServerUp('resumes agents');
  return { by, agent: sessionName(session) };
}

// Asks the server to wake the agent with the comment, written already: a refusal says so.
export async function wakeWith({ by, agent }: PlannedWake, comment: TicketEvent): Promise<string> {
  const commented = `Commented on ${comment.ticketId} (${eventRef(comment.id)})`;
  const wake: PeerWake = { comment: comment.id, by };
  const error = await postToServer(`/api/tickets/${encodeURIComponent(comment.ticketId)}/wake`, wake, WAKE_TIMEOUT_MS);
  if (error) throw new StripbayError('conflict', `${commented}, but its agent was not woken: ${error}`);
  return `${commented} and woke its agent "${agent}": it resumes with your comment`;
}
