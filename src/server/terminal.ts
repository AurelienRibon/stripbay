import type { BunRequest } from 'bun';
import { openInTerminal, terminalSettings, updateTerminalSettings } from '../core/terminal';
import { onceAtATime } from './agents';
import { guarded, json, type ServerContext } from './http';
import { parseTerminalPatch } from './input';

// The terminal an agent's session opens in: the choice in Settings, and the click that opens it.
export function terminalRoutes(ctx: ServerContext) {
  return {
    '/api/settings/terminal': {
      GET: guarded(ctx, () => json(terminalSettings(ctx.store.home, ctx.terminals))),
      PATCH: guarded(ctx, async (req) =>
        json(updateTerminalSettings(ctx.store.home, ctx.terminals, parseTerminalPatch(await req.json()))),
      ),
    },
    // Opening a session that is not running resumes it: once at a time, as Resume does.
    '/api/tickets/:id/sessions/:sessionId/terminal': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/sessions/:sessionId/terminal'>) => {
        const { id, sessionId } = req.params;
        const opened = await onceAtATime(ctx, sessionId, (launcher) =>
          openInTerminal(ctx.store, ctx.terminals, launcher, id, sessionId, ctx.readLive),
        );
        return json({ opened });
      }),
    },
  };
}
