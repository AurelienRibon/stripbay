import { setTintSettings, tintSettings } from '../core/tint';
import { guarded, json, type ServerContext } from './http';
import { parseTintSettings } from './input';

// The color of the sidebar, chosen in Settings: every page open takes it.
export function tintRoutes(ctx: ServerContext) {
  return {
    '/api/settings/tint': {
      GET: guarded(ctx, () => json(tintSettings(ctx.store.home))),
      PUT: guarded(ctx, async (req) => json(setTintSettings(ctx.store.home, parseTintSettings(await req.json())))),
    },
  };
}
