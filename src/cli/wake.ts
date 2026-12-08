import { stripbayPort } from '../core/config';
import { readCaller, type AgentCaller } from '../core/context';
import { openStore } from '../core/db';
import { StripbayError } from '../core/errors';
import { eventRef } from '../core/event-refs';
import { readLiveSessions } from '../core/live';
import { sessionName, sessionToWake, type PeerWake } from '../core/resume';
import { getTicket } from '../core/tickets';
import type { TicketEvent } from '../core/types';
import { isRecord } from '../core/validate';
import { isUp } from './server';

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
  if (!(await isUp())) {
    throw new StripbayError(
      'conflict',
      `The Stripbay server, which resumes agents, does not answer on ${stripbayPort()}`,
    );
  }
  return { by, agent: sessionName(session) };
}

// Asks the server to wake the agent with the comment, written already: a refusal says so.
export async function wakeWith({ by, agent }: PlannedWake, comment: TicketEvent): Promise<string> {
  const commented = `Commented on ${comment.ticketId} (${eventRef(comment.id)})`;
  const error = await postWake(comment.ticketId, { comment: comment.id, by });
  if (error) throw new StripbayError('conflict', `${commented}, but its agent was not woken: ${error}`);
  return `${commented} and woke its agent "${agent}": it resumes with your comment`;
}

// Null once the agent is resumed, else why not.
async function postWake(ticketId: string, wake: PeerWake): Promise<string | null> {
  const url = `http://127.0.0.1:${stripbayPort()}/api/tickets/${encodeURIComponent(ticketId)}/wake`;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(wake),
      signal: AbortSignal.timeout(WAKE_TIMEOUT_MS),
    });
    if (response.ok) return null;
    const body: unknown = await response.json().catch(() => null);
    return errorOf(body) ?? `the server answered ${response.status}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function errorOf(body: unknown): string | null {
  return isRecord(body) && typeof body.error === 'string' ? body.error : null;
}
