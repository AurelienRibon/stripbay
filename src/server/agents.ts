import type { BunRequest } from 'bun';
import { agentPresets } from '../core/agent-presets';
import { ticketActivity } from '../core/agent-steps';
import { nameBranch } from '../core/branch-name';
import { ticketConversation } from '../core/conversation';
import { failureDetail, recordJournal } from '../core/docket-journal';
import { DocketError, JournaledError } from '../core/errors';
import { launchAgent, stopAgent } from '../core/launch';
import { DOCKET, USER, type Caller } from '../core/context';
import { resumeAgent, sessionsToResumeOnBlockedMerge } from '../core/resume';
import { getTicket, getTicketDetail } from '../core/tickets';
import { AGENT_MODEL_NAMES, type JournalKind, type Ticket } from '../core/types';
import { guarded, json, type ServerContext } from './http';
import { parseAgentLaunch } from './input';

export function agentRoutes(ctx: ServerContext) {
  // Starting a session takes a second or two: a second click in the meantime would start another one.
  const launching = new Set<string>();
  return {
    '/api/agent-presets': { GET: guarded(ctx, () => json(agentPresets(ctx.store))) },
    '/api/tickets/:id/agent': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/agent'>) => {
        const launcher = ctx.launcher;
        if (!launcher) throw new DocketError('invalid', 'This server launches no agent');
        const options = parseAgentLaunch(await req.json());
        const { id } = getTicket(ctx.store, req.params.id);
        if (launching.has(id)) throw new DocketError('conflict', `An agent is already being launched on ${id}`);
        launching.add(id);
        try {
          await nameInEnglish(ctx, id);
          const work = {
            done: `Agent launched on ${id}`,
            failed: `Agent not launched on ${id}`,
            detail: `${AGENT_MODEL_NAMES[options.model]}, ${options.effort} effort`,
          };
          await journaled(ctx, id, work, () => launchAgent(ctx.store, launcher, id, options, ctx.readLive));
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
        const { id } = getTicket(ctx.store, req.params.id);
        const work = { done: `Agent resumed on ${id}`, failed: `Agent not resumed on ${id}` };
        await journaled(ctx, id, work, () => resumeOnce(ctx, id, req.params.sessionId, USER));
        return json(getTicketDetail(ctx.store, id, ctx.readLive()));
      }),
    },
    '/api/tickets/:id/sessions/:sessionId/stop': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/sessions/:sessionId/stop'>) => {
        const launcher = ctx.launcher;
        if (!launcher) throw new DocketError('invalid', 'This server stops no agent');
        const { id } = getTicket(ctx.store, req.params.id);
        const work = { done: `Agent stopped on ${id}`, failed: `Agent not stopped on ${id}` };
        await journaled(ctx, id, work, () => stopAgent(ctx.store, launcher, id, req.params.sessionId, ctx.readLive));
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
    const note = (kind: JournalKind, title: string, detail = '') =>
      recordJournal(ctx.store, { source: 'agents', kind, title, detail, ticketId });
    resumeOnce(ctx, ticketId, sessionId, DOCKET).then(
      () => {
        note('action', `Agent resumed on ${ticketId} to unblock its merge`);
        ctx.changes.notify();
      },
      (error: unknown) =>
        note('problem', `Agent not resumed on ${ticketId} to unblock its merge`, failureDetail(error)),
    );
  }
}

interface AgentWork {
  done: string;
  failed: string;
  detail?: string;
}

// An agent launched, resumed or stopped by the owner is journaled. So is a failure of the tools behind it (git,
// Claude Code): the owner gets one line, the journal all they said. Docket's own refusals (the ticket is held, the
// folder is gone) are the owner's to read, and are no news for the journal.
async function journaled<T>(ctx: ServerContext, ticketId: string, work: AgentWork, run: () => Promise<T>): Promise<T> {
  const note = (kind: JournalKind, title: string, detail = '') =>
    recordJournal(ctx.store, { source: 'agents', kind, title, detail, ticketId });
  try {
    const result = await run();
    note('action', work.done, work.detail);
    return result;
  } catch (error) {
    if (error instanceof DocketError && error.kind !== 'failed') throw error;
    note('problem', work.failed, failureDetail(error));
    throw new JournaledError(work.failed);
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
    recordJournal(ctx.store, {
      source: 'agents',
      kind: 'problem',
      title: `Branch of ${id} not named in English`,
      detail: failureDetail(error),
      ticketId: id,
    }),
  );
}
