import type { BunRequest } from 'bun';
import { agentPresets, setAgentPresets } from '../core/agent-presets';
import { ticketActivity } from '../core/agent-steps';
import { cliAgent, setCliAgent } from '../core/cli-agent';
import { nameBranch } from '../core/branch-name';
import { ticketConversation } from '../core/conversation';
import { deleteAgent } from '../core/delete-agent';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import { StripbayError, JournaledError } from '../core/errors';
import { launchAgent, removeAgents, stopAgent, type AgentLauncher, type LaunchOrigin } from '../core/launch';
import { STRIPBAY, USER, type Caller } from '../core/context';
import { dueAgents, failPendingAgent, nextStartAt, type DueAgent } from '../core/pending-agent';
import {
  deliverWords,
  journalUnheardAnswer,
  resumeAgent,
  sessionsToResumeOnBlockedMerge,
  sessionToWake,
  wakeForPeer,
} from '../core/resume';
import { scheduleTicket, unscheduleTicket } from '../core/schedule';
import { getTicket, getTicketDetail } from '../core/tickets';
import { AGENT_MODEL_NAMES, type AgentLaunch, type JournalKind, type Ticket } from '../core/types';
import { requireClaudeLogin, startWaiting } from './claude-login';
import { guarded, json, type ServerContext } from './http';
import { parseAgentLaunch, parseAgentPresets, parseLaunchCall, parsePeerWake, parseTicketSchedule } from './input';

export function agentRoutes(ctx: ServerContext) {
  return {
    '/api/settings/agent-presets': {
      GET: guarded(ctx, () => json(agentPresets(ctx.store))),
      PUT: guarded(ctx, async (req) => json(setAgentPresets(ctx.store, parseAgentPresets(await req.json())))),
    },
    // The agent the CLI starts on a ticket, now or at a set time, when it names none: the owner picks one in the UI.
    '/api/settings/cli-agent': {
      GET: guarded(ctx, () => json(cliAgent(ctx.store.home))),
      PUT: guarded(ctx, async (req) => json(setCliAgent(ctx.store.home, parseAgentLaunch(await req.json())))),
    },
    // Launched at that time by launchChosenAgents.
    '/api/tickets/:id/schedule': {
      PUT: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/schedule'>) => {
        if (!ctx.launcher) throw new StripbayError('invalid', 'This server launches no agent');
        const { id } = scheduleTicket(ctx.store, req.params.id, parseTicketSchedule(await req.json()), USER);
        return json(getTicketDetail(ctx.store, id, ctx.readLive()));
      }),
      DELETE: guarded(ctx, (req: BunRequest<'/api/tickets/:id/schedule'>) => {
        const { id } = unscheduleTicket(ctx.store, req.params.id, USER);
        return json(getTicketDetail(ctx.store, id, ctx.readLive()));
      }),
    },
    // From the launcher of the ticket, the chat, or a session with `stripbay launch`.
    '/api/tickets/:id/agent': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/agent'>) => {
        const { by, ...options } = parseLaunchCall(await req.json());
        const origin: LaunchOrigin = by ? { by: 'session', session: by } : { by: 'owner' };
        const { id } = getTicket(ctx.store, req.params.id);
        await journaled(ctx, id, launchWork(id, options), () => launchOnce(ctx, id, options, origin));
        return json(getTicketDetail(ctx.store, id, ctx.readLive()), 201);
      }),
    },
    // Fetched when the conversation panel opens, and again while the session runs.
    '/api/tickets/:id/sessions/:sessionId/conversation': {
      GET: guarded(ctx, (req: BunRequest<'/api/tickets/:id/sessions/:sessionId/conversation'>) =>
        json(ticketConversation(ctx.store, req.params.id, req.params.sessionId)),
      ),
    },
    // Polled by the ticker at the bottom of the timeline, while the session is at work on the ticket.
    '/api/tickets/:id/sessions/:sessionId/activity': {
      GET: guarded(ctx, (req: BunRequest<'/api/tickets/:id/sessions/:sessionId/activity'>) =>
        json(ticketActivity(ctx.store, req.params.id, req.params.sessionId, ctx.live())),
      ),
    },
    '/api/tickets/:id/sessions/:sessionId/resume': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/sessions/:sessionId/resume'>) => {
        const { id } = getTicket(ctx.store, req.params.id);
        const work = { done: `Agent resumed on ${id}`, failed: `Agent not resumed on ${id}` };
        await journaled(ctx, id, work, () => resumeOnce(ctx, id, req.params.sessionId, USER));
        return json(getTicketDetail(ctx.store, id, ctx.readLive()));
      }),
    },
    // A session wakes the agent of the ticket with the comment it just wrote there: `stripbay comment --wake`.
    '/api/tickets/:id/wake': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/wake'>) => {
        const wake = parsePeerWake(await req.json());
        const ticket = getTicket(ctx.store, req.params.id);
        const { sessionId } = sessionToWake(ctx.store, ticket, wake.by.sessionId, ctx.readLive());
        const work = { done: `Agent woken by a session on ${ticket.id}`, failed: `Agent not woken on ${ticket.id}` };
        await requireClaudeLogin(ctx);
        await journaled(ctx, ticket.id, work, () =>
          onceAtATime(ctx, sessionId, (launcher) => wakeForPeer(ctx.store, launcher, ticket.id, wake, ctx.readLive)),
        );
        return json(getTicketDetail(ctx.store, ticket.id, ctx.readLive()));
      }),
    },
    // The claim of a session that sits in the background hands it the owner's words: Stripbay brings them to it as
    // his own message. Refused, the claim tells them itself.
    '/api/tickets/:id/sessions/:sessionId/words': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/sessions/:sessionId/words'>) => {
        const { id } = getTicket(ctx.store, req.params.id);
        const work = {
          done: `Owner's words brought to the agent on ${id}`,
          failed: `Owner's words not brought on ${id}`,
        };
        await requireClaudeLogin(ctx);
        await journaled(ctx, id, work, () =>
          onceAtATime(ctx, req.params.sessionId, (launcher) =>
            deliverWords(ctx.store, launcher, id, req.params.sessionId, ctx.readLive),
          ),
        );
        return json({ ok: true });
      }),
    },
    '/api/tickets/:id/sessions/:sessionId': {
      DELETE: guarded(ctx, (req: BunRequest<'/api/tickets/:id/sessions/:sessionId'>) => {
        const { id } = deleteAgent(ctx.store, req.params.id, req.params.sessionId, ctx.readLive());
        return json(getTicketDetail(ctx.store, id, ctx.readLive()));
      }),
    },
    '/api/tickets/:id/sessions/:sessionId/stop': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/sessions/:sessionId/stop'>) => {
        const launcher = ctx.launcher;
        if (!launcher) throw new StripbayError('invalid', 'This server stops no agent');
        const { id } = getTicket(ctx.store, req.params.id);
        const work = { done: `Agent stopped on ${id}`, failed: `Agent not stopped on ${id}` };
        await journaled(ctx, id, work, () => stopAgent(ctx.store, launcher, id, req.params.sessionId, ctx.readLive));
        return json(getTicketDetail(ctx.store, id, ctx.readLive()));
      }),
    },
  };
}

// The owner deletes the ticket with its agents: those in the background are stopped and leave Claude Code's list
// first. One that resists keeps the ticket.
export async function removeTicketAgents(ctx: ServerContext, ref: string): Promise<void> {
  const launcher = ctx.launcher;
  if (!launcher) throw new StripbayError('invalid', 'This server stops no agent');
  const { id } = getTicket(ctx.store, ref);
  const work = { done: `Agents of ${id} stopped and removed`, failed: `Agents of ${id} not stopped, ticket kept` };
  await journaled(ctx, id, work, () => removeAgents(ctx.store, launcher, id, ctx.readLive()));
}

// The agent chosen with a new ticket starts once the ticket is rewritten, the agent of a scheduled ticket at its
// time: at start for those due while the server was down, after each change, and at the next time a schedule sets.
// The wall clock is read again at least every 30 seconds: the timers of a Mac stand still while it sleeps. One that
// fails to start leaves the reason in the timeline, and all the tools said in the journal. Returns how to stop.
export function launchChosenAgents(ctx: ServerContext): () => void {
  if (!ctx.launcher) return () => {};
  const starting = new Set<string>(); // until the launch, or its failure, is written
  const waiting = () => dueAgents(ctx.store).filter(({ ticketId }) => !starting.has(ticketId));
  let timer: Timer | undefined;
  const launchDue = () => {
    void startWaiting(ctx, waiting, (due) => {
      starting.add(due.ticketId);
      launchChosen(ctx, due).finally(() => {
        starting.delete(due.ticketId);
        ctx.changes.notify();
      });
    });
    clearTimeout(timer);
    const next = nextStartAt(ctx.store);
    if (next) timer = setTimeout(launchDue, Math.min(Math.max(Date.parse(next) - Date.now(), 0), RECHECK_MS));
  };
  launchDue();
  const unsubscribe = ctx.changes.subscribe(launchDue);
  return () => {
    unsubscribe();
    clearTimeout(timer);
  };
}

const RECHECK_MS = 30_000;

function launchChosen(ctx: ServerContext, { ticketId, agent, startAt }: DueAgent): Promise<void> {
  const work = launchWork(ticketId, agent);
  const origin: LaunchOrigin = startAt ? { by: 'schedule', startAt } : { by: 'owner' };
  const why = startAt ? 'by its schedule' : 'chosen with the ticket';
  return launchOnce(ctx, ticketId, agent, origin)
    .then(() => noteAgent(ctx, ticketId, 'action', work.done, `${work.detail}, ${why}`))
    .catch((error: unknown) => {
      noteAgent(ctx, ticketId, 'problem', work.failed, failureDetail(error));
      failPendingAgent(ctx.store, ticketId, errorMessage(error));
    })
    .catch((error: unknown) => console.error(`Agent of ${ticketId} not launched:`, errorMessage(error)))
    .then(() => {});
}

// Stripbay could not merge the work of the tickets: their agents that hear nothing are resumed to fix it.
// One Stripbay may not resume (in a terminal, in the middle of a turn, its folder gone) is left as it is: the
// owner sees the merge blocked.
export function resumeOnBlockedMerge(ctx: ServerContext, ticketIds: string[]): void {
  if (!ctx.launcher) return;
  for (const { ticketId, sessionId } of sessionsToResumeOnBlockedMerge(ctx.store, ticketIds, ctx.readLive())) {
    const why = 'to unblock its merge';
    resumeOnce(ctx, ticketId, sessionId, STRIPBAY).then(
      () => {
        noteAgent(ctx, ticketId, 'action', `Agent resumed on ${ticketId} ${why}`);
        ctx.changes.notify();
      },
      (error: unknown) =>
        noteAgent(ctx, ticketId, 'problem', `Agent not resumed on ${ticketId} ${why}`, failureDetail(error)),
    );
  }
}

export interface AgentWork {
  done: string;
  failed: string;
  detail?: string;
}

function launchWork(ticketId: string, options: AgentLaunch): Required<AgentWork> {
  return {
    done: `Agent launched on ${ticketId}`,
    failed: `Agent not launched on ${ticketId}`,
    detail: `${AGENT_MODEL_NAMES[options.model]}, ${options.effort} effort`,
  };
}

// An agent launched, resumed or stopped by the owner is journaled. So is a failure of the tools behind it (git,
// Claude Code): the owner gets one line, the journal all they said. Stripbay's own refusals (the ticket is held, the
// folder is gone) are the owner's to read, and are no news for the journal.
export async function journaled<T>(
  ctx: ServerContext,
  ticketId: string,
  work: AgentWork,
  run: () => Promise<T>,
): Promise<T> {
  try {
    const result = await run();
    noteAgent(ctx, ticketId, 'action', work.done, work.detail);
    return result;
  } catch (error) {
    if (error instanceof StripbayError && error.kind !== 'failed') throw error;
    throw new JournaledError(work.failed, noteAgent(ctx, ticketId, 'problem', work.failed, failureDetail(error)));
  }
}

function noteAgent(ctx: ServerContext, ticketId: string, kind: JournalKind, title: string, detail = ''): number | null {
  return recordJournal(ctx.store, { source: 'agents', kind, title, detail, ticketId });
}

// Starting a session takes a second or two: a second launch in the meantime would start another one.
async function launchOnce(
  ctx: ServerContext,
  ref: string,
  options: AgentLaunch,
  origin?: LaunchOrigin,
): Promise<Ticket> {
  if (!ctx.launcher) throw new StripbayError('invalid', 'This server launches no agent');
  const { id } = getTicket(ctx.store, ref);
  await requireClaudeLogin(ctx);
  if (ctx.launching.has(id)) throw new StripbayError('conflict', `An agent is already being launched on ${id}`);
  ctx.launching.add(id);
  try {
    await nameInEnglish(ctx, id);
    return await launchAgent(ctx.store, ctx.launcher, id, options, ctx.readLive, origin);
  } finally {
    ctx.launching.delete(id);
  }
}

// A session already being resumed is not resumed again meanwhile: the second one would be a copy.
async function resumeOnce(ctx: ServerContext, ticketId: string, sessionId: string, caller: Caller): Promise<Ticket> {
  await requireClaudeLogin(ctx);
  return onceAtATime(ctx, sessionId, (launcher) =>
    resumeAgent(ctx.store, launcher, ticketId, sessionId, ctx.readLive, caller).catch((error: unknown) => {
      journalUnheardAnswer(ctx.store, ticketId, sessionId, errorMessage(error), ctx.readLive());
      throw error;
    }),
  );
}

export async function onceAtATime<T>(
  ctx: ServerContext,
  sessionId: string,
  resume: (launcher: AgentLauncher) => Promise<T>,
): Promise<T> {
  if (!ctx.launcher) throw new StripbayError('invalid', 'This server resumes no agent');
  if (ctx.resuming.has(sessionId)) throw new StripbayError('conflict', 'This session is already being resumed');
  ctx.resuming.add(sessionId);
  try {
    return await resume(ctx.launcher);
  } finally {
    ctx.resuming.delete(sessionId);
  }
}

// A ticket without a slug would get its branch named after its title, in the language it is written in. The model
// failing must not stop the launch: the branch then takes the words of the title.
async function nameInEnglish(ctx: ServerContext, id: string): Promise<void> {
  if (!ctx.namer) return;
  await nameBranch(ctx.store, ctx.namer, id).catch((error: unknown) =>
    noteAgent(ctx, id, 'problem', `Branch of ${id} not named in English`, failureDetail(error)),
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
