import { existsSync } from 'node:fs';
import { getApp } from './apps';
import { readBackgroundShells } from './background-shells';
import { claudeProjectsDir } from './config';
import { USER, type AgentCaller, type Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { DocketError } from './errors';
import { insertEvent } from './events';
import type { AgentLauncher } from './launch';
import { recordLaunchedSession } from './launched';
import { BUSY, isSitting, type LiveMap, type RunningSession } from './live';
import { checkOwnerActions } from './owner-actions';
import { markTold, newsLines } from './owner-news';
import { getPr, hasPendingMerge } from './prs';
import { resumeBlocker } from './resume-rules';
import { ticketSession, ticketSessions } from './sessions';
import { getTicket } from './tickets';
import { transcriptPath } from './transcript-tail';
import type { OwnerAction, Ticket, TicketSession, TicketStatus } from './types';

// Gets a session of the ticket going again, in the background: one that ended, or one that sits there deaf or
// stopped on an API error. Its conversation goes on where it was, on a prompt to listen again and carry on.
// One still running is stopped first: Claude Code would start a copy of it. What the owner did meanwhile is
// in the prompt, and passed on as its claim would (the owner's words take the ticket back): the claim repeats
// none of it.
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
  const name = sessionName(session);
  const blocker = resumeBlocker(ticket, session);
  if (blocker) throw new DocketError('conflict', `The session "${name}" ${blocker}`);
  checkFolder(session, name);
  if (session.live?.jobId) await launcher.stop(session.live.jobId, session.live.pid);
  const event = { title: `Agent resumed: ${name}`, caller };
  await resumeWithNews(store, launcher, ticket, session, readLive, { prompt: resumePrompt, event });
  return getTicket(store, ticket.id);
}

// How the owner's words reach a session that listens on his tickets: as his own message once it sits in the
// background (deliverWords), else through its claim, as a notification. In the middle of a turn in the background,
// the answer to a request waits for its end: it is the go-ahead the session needs, and only his message carries one.
export type WordsWay = 'message' | 'later' | 'claim';

export function wordsWay(actions: OwnerAction[], running: RunningSession | undefined): WordsWay {
  const words = actions.filter((action) => action.comment !== null);
  if (!running?.jobId || !words.length) return 'claim';
  if (isSitting(running)) return 'message';
  return running.status === BUSY && words.some((action) => action.kind === 'handled') ? 'later' : 'claim';
}

// Brings the owner's words on the tickets of a session that listens to it as his own message: Docket stops the
// session and resumes it with them as its prompt, a turn of the user for Claude Code. Told by its claim, they are a
// notification, which neither the model nor auto mode takes for his consent. Only for a session in the background
// that sits there with nothing running but its claim: stopping it would cut short a turn, or a command it waits on.
// The receipt under his words tells the owner, the timeline nothing more.
export async function deliverWords(
  store: Store,
  launcher: AgentLauncher,
  ref: string,
  sessionId: string,
  readLive: () => LiveMap,
  projectsDir: string = claudeProjectsDir(),
): Promise<void> {
  const ticket = getTicket(store, ref);
  const live = readLive();
  const session = ticketSession(store, ticket.id, sessionId, live);
  const name = sessionName(session);
  const running = live.get(sessionId);
  const blocker = deliveryBlocker(running, projectsDir) ?? (hasWords(store, ticket.id, sessionId) ? null : NO_WORDS);
  if (blocker) throw new DocketError('conflict', `The session "${name}" ${blocker}`);
  checkFolder(session, name);
  if (running?.jobId) await launcher.stop(running.jobId, running.pid);
  await resumeWithNews(store, launcher, ticket, session, readLive, { prompt: deliveryPrompt, event: null });
}

// Docket could not merge the pull request: on each of its tickets that no agent listens on, the session that
// worked on it last is to resume, each session once. Its prompt tells it why.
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
// the owner does from now on. `news`: what he did meanwhile, as the claim prints it.
export function resumePrompt(ticketIds: string[], news: string[]): string {
  const claim = `Run \`docket claim ${ticketIds.join(' ')}\` with the Monitor tool again`;
  if (!news.length) {
    return (
      `/docket Docket resumed you on ${ticketIds.join(', ')}: you had stopped listening, or your last turn was cut ` +
      `short. ${claim}, then carry on where you stopped, or keep listening if nothing was left to do.`
    );
  }
  const brief =
    `/docket Docket resumed you on ${ticketIds.join(', ')}, for what the owner did while you were not listening. ` +
    `${claim} (it repeats none of it), then act on it.`;
  return `${brief}\n\n${news.join('\n')}`;
}

// The prompt Docket brings the owner's words with: no slash command, the session was listening a moment ago and has
// the skill.
export function deliveryPrompt(ticketIds: string[], news: string[]): string {
  const brief =
    `Docket resumed you on ${ticketIds.join(', ')}, for what the owner wrote there: his words come to you as his ` +
    `own message. Run \`docket claim ${ticketIds.join(' ')}\` with the Monitor tool again (it repeats none of it), ` +
    'then act on them.';
  return `${brief}\n\n${news.join('\n')}`;
}

// How a session is resumed: the prompt it is told what the owner did with, and what the timeline says of it.
interface Resumption {
  prompt: (ticketIds: string[], news: string[]) => string;
  event: { title: string; caller: Caller } | null;
}

// Resumes the session on its open tickets, with what the owner did since it was last told, which it is told now.
async function resumeWithNews(
  store: Store,
  launcher: AgentLauncher,
  ticket: Ticket,
  session: TicketSession,
  readLive: () => LiveMap,
  { prompt, event }: Resumption,
): Promise<void> {
  const { sessionId } = session;
  const ids = openTickets(store, sessionId, ticket.id);
  // The owner is done when the session is resumed: no comment waits for the status change of a send back.
  const heard = checkOwnerActions(store, ids, null, sessionId);
  const { agentInstructions } = getApp(store, ticket.app);
  const told = prompt(ids, newsLines(store, ids, heard.actions));
  await launcher.resume({ sessionId, cwd: session.cwd, prompt: told, instructions: agentInstructions });
  writeTx(store, () => {
    const at = nowIso();
    if (event) insertEvent(store, ticket.id, { kind: 'system', title: event.title }, event.caller, at);
    recordLaunchedSession(store, sessionId, at);
  });
  if (heard.actions.length) markTold(store, ids, agentOf(session), heard, readLive());
}

const NO_WORDS = 'has no words of the owner to hear';

// Why Docket does not stop the session to bring it the owner's words: to read after its name. Null when it does.
function deliveryBlocker(running: RunningSession | undefined, projectsDir: string): string | null {
  if (!running) return 'is not running';
  if (!running.jobId) return 'runs in a terminal, not in the background';
  if (!isSitting(running)) return 'is in the middle of a turn';
  const path = transcriptPath(projectsDir, running.sessionId, running.cwd);
  return readBackgroundShells(path, running.startedAt).length ? 'runs commands in the background' : null;
}

// Whether the owner wrote on the tickets of the session since it was last told.
function hasWords(store: Store, ticketId: string, sessionId: string): boolean {
  const ids = openTickets(store, sessionId, ticketId);
  return checkOwnerActions(store, ids, null, sessionId).actions.some((action) => action.comment !== null);
}

function sessionName(session: TicketSession): string {
  return session.live?.name ?? session.name ?? session.sessionId;
}

function checkFolder(session: TicketSession, name: string): void {
  if (!existsSync(session.cwd)) {
    throw new DocketError('conflict', `The folder the session "${name}" worked in is gone: ${session.cwd}`);
  }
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

// The session as it last ran docket on the ticket.
function agentOf({ sessionId, cwd, branch, name }: TicketSession): AgentCaller {
  return { author: 'agent', sessionId, cwd, branch, name };
}
