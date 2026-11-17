import { generalSettings, updateGeneralSettings } from '../core/general';
import { guarded, json, type ServerContext } from './http';
import { parseGeneralPatch } from './input';

// The settings of Docket as a whole. The Anthropic key stays on the server: the browser sees its end only.
export function generalRoutes(ctx: ServerContext) {
  return {
    '/api/settings/general': {
      GET: guarded(ctx, () => json(generalSettings(ctx.store.home))),
      PATCH: guarded(ctx, async (req) =>
        json(updateGeneralSettings(ctx.store.home, parseGeneralPatch(await req.json()))),
      ),
    },
  };
}
