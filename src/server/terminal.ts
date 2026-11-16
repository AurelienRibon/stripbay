import type { BunRequest } from 'bun';
import { openInTerminal, terminalSettings, updateTerminalSettings } from '../core/terminal';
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
    '/api/tickets/:id/sessions/:sessionId/terminal': {
      POST: guarded(
        ctx,
        async (req: BunRequest<'/api/tickets/:id/sessions/:sessionId/terminal'>) =>
          json({
            opened: await openInTerminal(ctx.store, ctx.terminals, req.params.id, req.params.sessionId, ctx.live()),
          }),
        { writes: false },
      ),
    },
  };
}
