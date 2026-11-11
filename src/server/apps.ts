import type { BunRequest } from 'bun';
import pkg from '../../package.json';
import { createApp, listAppsWithCounts, updateApp } from '../core/apps';
import { guarded, json, type ServerContext } from './http';
import { parseAppPatch, parseNewApp } from './input';

export function appRoutes(ctx: ServerContext) {
  return {
    '/api/health': { GET: guarded(ctx, () => json({ ok: true, version: pkg.version })) },
    '/api/apps': {
      GET: guarded(ctx, () => json(listAppsWithCounts(ctx.store))),
      POST: guarded(ctx, async (req) => json(createApp(ctx.store, parseNewApp(await req.json())), 201)),
    },
    '/api/apps/:key': {
      PATCH: guarded(ctx, async (req: BunRequest<'/api/apps/:key'>) =>
        json(updateApp(ctx.store, req.params.key, parseAppPatch(await req.json()))),
      ),
    },
  };
}
