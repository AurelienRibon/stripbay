import type { BunRequest } from 'bun';
import { agentPresets } from '../core/agent-presets';
import { ticketActivity } from '../core/agent-steps';
import { nameBranch } from '../core/branch-name';
import { ticketConversation } from '../core/conversation';
import { DocketError } from '../core/errors';
import { launchAgent, stopAgent } from '../core/launch';
import { DOCKET, USER, type Caller } from '../core/context';
import { resumeAgent, sessionsToResumeOnBlockedMerge } from '../core/resume';
import { getTicket, getTicketDetail } from '../core/tickets';
import type { Ticket } from '../core/types';
import { guarded, json, type ServerContext } from './http';
import { parseAgentLaunch } from './input';

export function agentRoutes(ctx: ServerContext) {
  // Starting a session takes a second or two: a second click in the meantime would start another one.
  const launching = new Set<string>();
  return {
    '/api/agent-presets': { GET: guarded(ctx, () => json(agentPresets(ctx.store))) },
    '/api/tickets/:id/agent': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/agent'>) => {
        if (!ctx.launcher) throw new DocketError('invalid', 'This server launches no agent');
        const options = parseAgentLaunch(await req.json());
        const { id } = getTicket(ctx.store, req.params.id);
        if (launching.has(id)) throw new DocketError('conflict', `An agent is already being launched on ${id}`);
        launching.add(id);
        try {
          await nameInEnglish(ctx, id);
          await launchAgent(ctx.store, ctx.launcher, id, options, ctx.readLive);
        } finally {
          launching.delete(id);
        }
        return json(getTicketDetail(ctx.store, id, ctx.readLive()), 201);
      }),
    },
    // Fetched when the conversation panel opens, and again while the session runs.
    '/api/tickets/:id/sessions/:sessionId/conversation': {
      GET: guarded(ctx, (req: BunRequest<'/api/tickets/:id/sessions/:sessionId/conversation'>) =>
        json(ticketConversation(ctx.store, req.params.id, req.params.sessionId)),
      ),
    },
    // Polled by the ticker at the bottom of the timeline, while the session holds the ticket.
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
    '/api/tickets/:id/sessions/:sessionId/stop': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/sessions/:sessionId/stop'>) => {
        if (!ctx.launcher) throw new DocketError('invalid', 'This server stops no agent');
        const { id } = await stopAgent(ctx.store, ctx.launcher, req.params.id, req.params.sessionId, ctx.readLive);
        return json(getTicketDetail(ctx.store, id, ctx.readLive()));
      }),
    },
  };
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
