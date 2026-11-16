import type { BunRequest } from 'bun';
import { agentPresets } from '../core/agent-presets';
import { ticketActivity } from '../core/agent-steps';
import { nameBranch } from '../core/branch-name';
import { ticketConversation } from '../core/conversation';
import { deleteAgent } from '../core/delete-agent';
import { DocketError } from '../core/errors';
import { launchAgent, stopAgent } from '../core/launch';
import { DOCKET, USER, type Caller } from '../core/context';
import { dueAgents, failPendingAgent } from '../core/pending-agent';
import { resumeAgent, sessionsToResumeOnBlockedMerge } from '../core/resume';
import { getTicket, getTicketDetail } from '../core/tickets';
import type { AgentLaunch, Ticket } from '../core/types';
import { guarded, json, type ServerContext } from './http';
import { parseAgentLaunch } from './input';

export function agentRoutes(ctx: ServerContext) {
  return {
    '/api/agent-presets': { GET: guarded(ctx, () => json(agentPresets(ctx.store))) },
    '/api/tickets/:id/agent': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/agent'>) => {
        const options = parseAgentLaunch(await req.json());
        const { id } = await launchOnce(ctx, req.params.id, options);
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
        const { id } = await resumeOnce(ctx, req.params.id, req.params.sessionId, USER);
        return json(getTicketDetail(ctx.store, id, ctx.readLive()));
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
        if (!ctx.launcher) throw new DocketError('invalid', 'This server stops no agent');
        const { id } = await stopAgent(ctx.store, ctx.launcher, req.params.id, req.params.sessionId, ctx.readLive);
        return json(getTicketDetail(ctx.store, id, ctx.readLive()));
      }),
    },
  };
}

// The agent chosen with a new ticket starts once the ticket is rewritten, at start for the tickets rewritten while
// the server was down and after each change. One that fails to start leaves the reason in the timeline. Returns
// how to stop.
export function launchChosenAgents(ctx: ServerContext): () => void {
  if (!ctx.launcher) return () => {};
  const starting = new Set<string>(); // until the launch, or its failure, is written
  const launchDue = () => {
    for (const { ticketId, agent } of dueAgents(ctx.store)) {
      if (starting.has(ticketId)) continue;
      starting.add(ticketId);
      launchOnce(ctx, ticketId, agent)
        .catch((error: unknown) => failPendingAgent(ctx.store, ticketId, errorMessage(error)))
        .catch((error: unknown) => console.error(`Agent chosen with ${ticketId} not launched:`, errorMessage(error)))
        .finally(() => {
          starting.delete(ticketId);
          ctx.changes.notify();
        });
    }
  };
  launchDue();
  return ctx.changes.subscribe(launchDue);
}

// Docket could not merge the pull request: the agents of its tickets that hear nothing are resumed to fix it.
// One Docket may not resume (in a terminal, in the middle of a turn, its folder gone) is left as it is: the
// owner sees the merge blocked.
export function resumeOnBlockedMerge(ctx: ServerContext, url: string): void {
  if (!ctx.launcher) return;
  for (const { ticketId, sessionId } of sessionsToResumeOnBlockedMerge(ctx.store, url, ctx.readLive())) {
    resumeOnce(ctx, ticketId, sessionId, DOCKET).then(
      () => ctx.changes.notify(),
      (error: unknown) => console.error(`Agent not resumed on ${ticketId}:`, errorMessage(error)),
    );
  }
}

// Starting a session takes a second or two: a second launch in the meantime would start another one.
async function launchOnce(ctx: ServerContext, ref: string, options: AgentLaunch): Promise<Ticket> {
  if (!ctx.launcher) throw new DocketError('invalid', 'This server launches no agent');
  const { id } = getTicket(ctx.store, ref);
  if (ctx.launching.has(id)) throw new DocketError('conflict', `An agent is already being launched on ${id}`);
  ctx.launching.add(id);
  try {
    await nameInEnglish(ctx, id);
    return await launchAgent(ctx.store, ctx.launcher, id, options, ctx.readLive);
  } finally {
    ctx.launching.delete(id);
  }
}

// A session already being resumed is not resumed again meanwhile: the second one would be a copy.
async function resumeOnce(ctx: ServerContext, ticketId: string, sessionId: string, caller: Caller): Promise<Ticket> {
  if (!ctx.launcher) throw new DocketError('invalid', 'This server resumes no agent');
  if (ctx.resuming.has(sessionId)) throw new DocketError('conflict', 'This session is already being resumed');
  ctx.resuming.add(sessionId);
  try {
    return await resumeAgent(ctx.store, ctx.launcher, ticketId, sessionId, ctx.readLive, caller);
  } finally {
    ctx.resuming.delete(sessionId);
  }
}

// A ticket without a slug would get its branch named after its title, in the language it is written in. The model
// failing must not stop the launch: the branch then takes the words of the title.
async function nameInEnglish(ctx: ServerContext, id: string): Promise<void> {
  if (!ctx.namer) return;
  await nameBranch(ctx.store, ctx.namer, id).catch((error: unknown) =>
    console.error(`Could not name the branch of ${id}:`, error),
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
