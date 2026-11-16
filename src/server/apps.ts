import type { BunRequest } from 'bun';
import pkg from '../../package.json';
import { workingByApp } from '../core/agents';
import { createApp, deleteApp, listAppsWithCounts, updateApp } from '../core/apps';
import { guarded, json, type ServerContext } from './http';
import { parseAppPatch, parseNewApp } from './input';

type AppRequest = BunRequest<'/api/apps/:key'>;

export function appRoutes(ctx: ServerContext) {
  return {
    '/api/health': { GET: guarded(ctx, () => json({ ok: true, version: pkg.version })) },
    '/api/apps': {
      GET: guarded(ctx, () => json(listAppsWithCounts(ctx.store, workingByApp(ctx.store, ctx.live())))),
      POST: guarded(ctx, async (req) => json(createApp(ctx.store, parseNewApp(await req.json())), 201)),
    },
    '/api/apps/:key': {
      PATCH: guarded(ctx, async (req: AppRequest) =>
        json(updateApp(ctx.store, req.params.key, parseAppPatch(await req.json()))),
      ),
      DELETE: guarded(ctx, (req: AppRequest) => {
        deleteApp(ctx.store, req.params.key);
        return json({ ok: true });
      }),
    },
  };
}
