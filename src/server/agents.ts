import type { BunRequest } from 'bun';
import { agentPresets } from '../core/agent-presets';
import { nameBranch } from '../core/branch-name';
import { ticketConversation } from '../core/conversation';
import { DocketError } from '../core/errors';
import { launchAgent, stopAgent } from '../core/launch';
import { resumeAgent } from '../core/resume';
import { getTicket, getTicketDetail } from '../core/tickets';
import { guarded, json, type ServerContext } from './http';
import { parseAgentLaunch } from './input';

export function agentRoutes(ctx: ServerContext) {
  // Starting a session takes a second or two: a second click in the meantime would start another one.
  const launching = new Set<string>();
  // The same for a session being resumed: a second one would be a copy.
  const resuming = new Set<string>();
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
    '/api/tickets/:id/sessions/:sessionId/resume': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/sessions/:sessionId/resume'>) => {
        if (!ctx.launcher) throw new DocketError('invalid', 'This server resumes no agent');
        const { sessionId } = req.params;
        if (resuming.has(sessionId)) throw new DocketError('conflict', 'This session is already being resumed');
        resuming.add(sessionId);
        try {
          const { id } = await resumeAgent(ctx.store, ctx.launcher, req.params.id, sessionId, ctx.readLive);
          return json(getTicketDetail(ctx.store, id, ctx.readLive()));
        } finally {
          resuming.delete(sessionId);
        }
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

// A ticket without a slug would get its branch named after its title, in the language it is written in. The model
// failing must not stop the launch: the branch then takes the words of the title.
async function nameInEnglish(ctx: ServerContext, id: string): Promise<void> {
  if (!ctx.namer) return;
  await nameBranch(ctx.store, ctx.namer, id).catch((error: unknown) =>
    console.error(`Could not name the branch of ${id}:`, error),
  );
}
