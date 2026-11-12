import { existsSync } from 'node:fs';
import { getApp } from './apps';
import { claimTicket, runningHolder } from './claim';
import { USER, type AgentCaller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { DocketError } from './errors';
import { insertEvent } from './events';
import type { LiveMap } from './live';
import { getTicket } from './tickets';
import type { AgentLaunch, Ticket, TicketStatus } from './types';

// Starts Claude Code sessions that work on their own, in the background.
export interface AgentLauncher {
  // Starts a session in `cwd` on the prompt, and resolves to its session id.
  launch(request: LaunchRequest): Promise<string>;
}

export interface LaunchRequest extends AgentLaunch {
  cwd: string;
  prompt: string;
}

// A ticket still to do, or one whose agent is gone.
const LAUNCHABLE: TicketStatus[] = ['backlog', 'todo', 'doing'];

// Starts an agent on the ticket, in the folder of its app, and claims the ticket for it: the session shows
// on the ticket at once, and no other agent picks the ticket in the meantime. `readLive` reads the running
// sessions at the time it is called.
export async function launchAgent(
  store: Store,
  launcher: AgentLauncher,
  ref: string,
  options: AgentLaunch,
  readLive: () => LiveMap,
): Promise<Ticket> {
  const ticket = getTicket(store, ref);
  checkLaunchable(store, ticket, readLive());
  const cwd = appFolder(store, ticket);
  const sessionId = await launcher.launch({ ...options, cwd, prompt: agentPrompt(ticket) });
  const agent: AgentCaller = { author: 'agent', sessionId, cwd, branch: null, name: null };
  const live = readLive();
  return writeTx(store, () => {
    const title = `Agent launched: ${options.model}, ${options.effort} effort`;
    insertEvent(store, ticket.id, { kind: 'system', title }, USER, nowIso());
    return claimTicket(store, ticket.id, agent, live);
  });
}

// The title names the session: Claude Code titles it from its first prompt.
export function agentPrompt(ticket: Pick<Ticket, 'id' | 'title'>): string {
  return `Use the docket skill: claim ${ticket.id} (${ticket.title}) and work on it.`;
}

function checkLaunchable(store: Store, ticket: Ticket, live: LiveMap): void {
  if (!LAUNCHABLE.includes(ticket.status)) {
    throw new DocketError('conflict', `${ticket.id} is in ${ticket.status}: an agent starts on a ticket still to do`);
  }
  const holder = runningHolder(store, ticket, live);
  if (holder) throw new DocketError('conflict', `${ticket.id} is held by the running session ${holder}`);
}

function appFolder(store: Store, ticket: Ticket): string {
  const app = getApp(store, ticket.app);
  const folder = app.paths.find((path) => existsSync(path));
  if (folder) return folder;
  throw new DocketError(
    'invalid',
    `The app "${app.key}" has no folder on this machine for the agent to work in: ` +
      `docket app edit ${app.key} --path <dir>`,
  );
}
