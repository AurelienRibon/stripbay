import { anthropicSettings, updateAnthropicSettings } from '../core/anthropic';
import { guarded, json, type ServerContext } from './http';
import { parseAnthropicPatch } from './input';

// The Anthropic key of the ticket rewrite. It stays on the server: the browser sees its end only.
export function anthropicRoutes(ctx: ServerContext) {
  return {
    '/api/settings/anthropic': {
      GET: guarded(ctx, () => json(anthropicSettings(ctx.store.home))),
      PATCH: guarded(ctx, async (req) =>
        json(updateAnthropicSettings(ctx.store.home, parseAnthropicPatch(await req.json()))),
      ),
    },
  };
}
