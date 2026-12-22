import type { BunRequest } from 'bun';
import pkg from '../../package.json';
import { workingByApp } from '../core/agents';
import { createApp, deleteApp, listAppsWithCounts, updateApp } from '../core/apps';
import { listTicketBriefs } from '../core/tickets';
import { guarded, json, type ServerContext } from './http';
import { parseAppPatch, parseNewApp } from './input';

type AppRequest = BunRequest<'/api/apps/:key'>;
type BriefsRequest = BunRequest<'/api/apps/:key/briefs'>;

export function appRoutes(ctx: ServerContext) {
  return {
    // What Stripbay.app shows in the menu bar, and the process it stops when it quits.
    '/api/health': {
      GET: guarded(ctx, () =>
        json({ ok: true, version: pkg.version, pid: process.pid, update: ctx.updater?.status() ?? null }),
      ),
    },
    '/api/apps': {
      GET: guarded(ctx, () => json(listAppsWithCounts(ctx.store, workingByApp(ctx.store, ctx.live())))),
      // What this Mac needs depends on the apps: gh for one on GitHub, glab on GitLab.
      POST: guarded(ctx, async (req) => {
        const app = createApp(ctx.store, parseNewApp(await req.json()));
        void ctx.doctor?.check();
        return json(app, 201);
      }),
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
    '/api/apps/:key/briefs': {
      GET: guarded(ctx, (req: BriefsRequest) => json(listTicketBriefs(ctx.store, req.params.key))),
    },
  };
}
