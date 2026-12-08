import { allowCall, BEFORE_CALL_PATH, DENIED_CALL_PATH, parseDenial, parseToolCall } from '../claude/hooks';
import { isAllowed, requestDenied } from '../core/denied';
import { guarded, json, type ServerContext } from './http';

// Where the Claude Code sessions Stripbay launched post their tool calls (claude/hooks.ts). An empty answer leaves
// the call to auto mode.
export function hookRoutes(ctx: ServerContext) {
  const { store } = ctx;
  return {
    // Before each tool call: one the owner allowed runs at once.
    [BEFORE_CALL_PATH]: {
      POST: guarded(
        ctx,
        async (req) => {
          const call = parseToolCall(await req.json());
          return call && isAllowed(store, call) ? json(allowCall()) : NOTHING();
        },
        { writes: false },
      ),
    },
    // A call auto mode refused: the owner is asked, on the ticket of the session.
    [DENIED_CALL_PATH]: {
      POST: guarded(ctx, async (req) => {
        const denial = parseDenial(await req.json());
        if (denial) requestDenied(store, denial);
        return NOTHING();
      }),
    },
  };
}

const NOTHING = () => new Response(null, { status: 204 });
