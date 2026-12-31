import type { FolderTrust } from './app-setup';
import { appFolder, getApp } from './apps';
import { branchName } from './branch-name';
import { claimedSession, claimTicket, runningHolder } from './claim';
import { STRIPBAY, USER, type AgentCaller, type Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { insertEvent, type EventInput } from './events';
import { isLaunchable } from './launch-rules';
import { recordLaunchedSession } from './launched';
import type { LiveMap } from './live';
import { journalRepository, type NewRepository } from './new-repository';
import { clearPendingAgent } from './pending-agent';
import { ticketSession, ticketSessions } from './sessions';
import { formatStartAt } from './start-time';
import { DEFAULT_EVENTS, formatTicketDetail } from './ticket-text';
import { changeStatus, getTicket, getTicketDetail } from './tickets';
import { AGENT_MODEL_NAMES, type AgentLaunch, type Ticket, type TicketDetail } from './types';

// Starts Claude Code sessions that work on their own, in the background.
export interface AgentLauncher {
  // Makes `folder` a git repository when it is in none and holds none (git/repository.ts). Null when there was
  // nothing to do.
  repository(folder: string): Promise<NewRepository | null>;
  // Whether Claude Code starts agents in `folder` (claude/trust.ts). Null when it cannot be told.
  trust(folder: string): Promise<FolderTrust | null>;
  // A git worktree for a session to work on the ticket `id` (bay-40) in, when `folder` is in a repository: the
  // one the ticket already has, else a new one named `name`. Null when there is no repository.
  worktree(folder: string, id: string, name: string): Promise<Worktree | null>;
  // Starts a session in `cwd` on the prompt, and resolves to its session id.
  launch(request: LaunchRequest): Promise<string>;
  // Stops a running background session, by its job id, once its process `pid` is gone. Its conversation is kept.
  stop(jobId: string, pid: number): Promise<void>;
  // Continues a session that is not running, in the background and on the prompt, under the id it has: in the folder
  // it was launched in, or in `cwd` when it ran in a terminal or that folder is gone. Resolves to its job id.
  resume(request: ResumeRequest): Promise<string>;
  // Takes a session out of Claude Code's background sessions, stopping it if it still runs. Its conversation
  // is kept, and resumes as before. Nothing to do for a session no longer listed.
  remove(sessionId: string): Promise<void>;
}

export interface Worktree {
  cwd: string; // the folder asked for, inside the worktree
  branch: string | null; // null on a detached HEAD
}

export interface LaunchRequest extends AgentLaunch {
  cwd: string;
  prompt: string;
  instructions: string; // of the app: auto mode allows what they allow
}

export interface ResumeRequest {
  sessionId: string;
  cwd: string;
  prompt: string | null; // null: it sits idle until the owner attaches to it
  instructions: string; // for a session that starts unattended there: one already unattended keeps its own
}

// Who starts the agent: the owner, a session (`stripbay launch`), or the schedule of the ticket, at the time it was
// set for.
export type LaunchOrigin =
  { by: 'owner' } | { by: 'session'; session: AgentCaller } | { by: 'schedule'; startAt: string };

// Body of POST /api/tickets/:id/agent. `by`: the session that asks with `stripbay launch`, absent for the owner.
export interface LaunchCall extends AgentLaunch {
  by?: AgentCaller;
}

const BY_OWNER: LaunchOrigin = { by: 'owner' };

// Starts an agent on the ticket, in a worktree of its own when the folder of its app is in a git repository (made
// first for a folder in none), and claims the ticket for it: the session shows on the ticket at once, and no other
// agent picks the ticket in the meantime. `readLive` reads the running sessions at the time it is called.
export async function launchAgent(
  store: Store,
  launcher: AgentLauncher,
  ref: string,
  options: AgentLaunch,
  readLive: () => LiveMap,
  origin: LaunchOrigin = BY_OWNER,
): Promise<Ticket> {
  const ticket = getTicket(store, ref);
  checkLaunchable(store, ticket, readLive(), origin);
  const event = launchEvent(options, origin);
  const folder = workFolder(store, ticket);
  const repository = await launcher.repository(folder);
  if (repository) journalRepository(store, ticket.id, repository);
  const worktree = await launcher.worktree(folder, ticket.id.toLowerCase(), branchName(ticket));
  const cwd = worktree?.cwd ?? folder;
  const detail = getTicketDetail(store, ticket.id, readLive());
  // As the agent finds the ticket: claimed, on the branch of its worktree.
  const claimed = { ...detail, status: 'doing' as const, branch: worktree?.branch ?? detail.branch };
  const prompt = agentPrompt(claimed, worktree !== null, store.home);
  const sessionId = await launcher.launch({ ...options, cwd, prompt, instructions: detail.agentInstructions });
  const agent: AgentCaller = { author: 'agent', sessionId, cwd: folder, branch: worktree?.branch ?? null, name: null };
  const live = readLive();
  return writeTx(store, () => {
    const at = nowIso();
    insertEvent(store, ticket.id, event, launcherOf(origin), at);
    recordLaunchedSession(store, sessionId, at);
    clearPendingAgent(store, ticket.id);
    return claimTicket(store, ticket.id, agent, live);
  });
}

// Stops a background session that works on the ticket: one launched by mistake, or gone astray. Its
// conversation is kept, the resume command takes it up again. A ticket it held goes back to todo, where an
// agent can be launched on it again.
export async function stopAgent(
  store: Store,
  launcher: AgentLauncher,
  ref: string,
  sessionId: string,
  readLive: () => LiveMap,
): Promise<Ticket> {
  const ticket = getTicket(store, ref);
  const session = ticketSession(store, ticket.id, sessionId, readLive());
  const name = session.live?.name ?? session.name ?? sessionId;
  if (!session.live) throw new StripbayError('conflict', `The session "${name}" is not running anymore`);
  if (!session.live.jobId) {
    throw new StripbayError(
      'invalid',
      `The session "${name}" runs in a terminal, not in the background: stop it there`,
    );
  }
  await launcher.stop(session.live.jobId, session.live.pid);
  return writeTx(store, () => {
    const at = nowIso();
    insertEvent(store, ticket.id, { kind: 'system', title: `Agent stopped: ${name}` }, USER, at);
    if (claimedSession(store, ticket.id) === sessionId)
      changeStatus(store, getTicket(store, ticket.id), 'todo', USER, at);
    return getTicket(store, ticket.id);
  });
}

// Takes the sessions at work on the ticket in the background out of Claude Code, which stops them, before the
// ticket is deleted: nothing would be left to drive them from. Their conversation is kept. One in a terminal is
// left to the owner, who sits in front of it.
export async function removeAgents(store: Store, launcher: AgentLauncher, ref: string, live: LiveMap): Promise<void> {
  const ticket = getTicket(store, ref);
  for (const session of ticketSessions(store, ticket.id, live)) {
    if (session.live?.jobId) await launcher.remove(session.sessionId);
  }
}

// Everything the agent needs to start working at its first turn. A slash command: Claude Code loads the
// stripbay skill with it, without a turn of the model. The first line names the session, Claude Code titles
// it from its first prompt. Then the ticket, as `stripbay claim` would print it.
export function agentPrompt(ticket: TicketDetail, inWorktree: boolean, home: string): string {
  const where = inWorktree
    ? 'You are in its worktree, on its branch: work here, do not make another one.'
    : 'No worktree was made for it: make yours in the repository you work in.';
  const brief = `/stripbay Work on ${ticket.id} (${ticket.title}). It is already claimed for you. ${where}`;
  return `${brief}\n\n${formatTicketDetail(ticket, home, DEFAULT_EVENTS)}`;
}

// A scheduled ticket starts from todo only: one taken in the meantime is not started a second time.
function checkLaunchable(store: Store, ticket: Ticket, live: LiveMap, origin: LaunchOrigin): void {
  if (!isLaunchable(ticket.status)) {
    throw new StripbayError('conflict', `${ticket.id} is in ${ticket.status}: an agent starts on a ticket still to do`);
  }
  if (origin.by === 'schedule' && ticket.status !== 'todo') {
    throw new StripbayError('conflict', `${ticket.id} is in ${ticket.status}: its schedule starts it from todo only`);
  }
  const holder = runningHolder(store, ticket, live);
  if (holder) throw new StripbayError('conflict', `${ticket.id} is held by the running session ${holder}`);
}

// The timeline says who launched it, and when a scheduled one starts late, how late: the server was not running at
// its time, or the Mac was asleep.
function launchEvent(options: AgentLaunch, origin: LaunchOrigin): EventInput {
  const setup = `${AGENT_MODEL_NAMES[options.model]}, ${options.effort} effort`;
  if (origin.by !== 'schedule') return { kind: 'system', title: `Agent launched: ${setup}` };
  const late = Date.now() - Date.parse(origin.startAt) > LATE_MS;
  const body = late ? `It was due ${formatStartAt(origin.startAt)}: Stripbay was not running then.` : '';
  return { kind: 'system', title: `Agent launched by its schedule: ${setup}`, body };
}

// Later than this, a scheduled start is late: the server checks the time far more often.
const LATE_MS = 60_000;

function launcherOf(origin: LaunchOrigin): Caller {
  if (origin.by === 'session') return origin.session;
  return origin.by === 'owner' ? USER : STRIPBAY;
}

function workFolder(store: Store, ticket: Ticket): string {
  const app = getApp(store, ticket.app);
  const folder = appFolder(app);
  if (folder) return folder;
  throw new StripbayError(
    'invalid',
    `The app "${app.key}" has no folder on this machine for the agent to work in: ` +
      `stripbay app edit ${app.key} --path <dir>`,
  );
}
