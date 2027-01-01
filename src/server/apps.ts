import type { BunRequest } from 'bun';
import pkg from '../../package.json';
import { workingByApp } from '../core/agents';
import { openToTrust } from '../core/app-setup';
import { createApp, deleteApp, listAppsWithCounts, updateApp } from '../core/apps';
import { StripbayError } from '../core/errors';
import { listTicketBriefs } from '../core/tickets';
import type { ListedApp } from '../core/types';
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
      GET: guarded(ctx, () => json(listedApps(ctx))),
      // What this Mac needs depends on the apps: gh for one on GitHub.
      POST: guarded(ctx, async (req) => {
        const app = createApp(ctx.store, parseNewApp(await req.json()));
        void ctx.doctor?.check();
        await ctx.setups?.check(); // its page opens on what is left to do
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
    // Opens a terminal where Claude Code asks the owner whether he trusts the folder of the app.
    '/api/apps/:key/trust': {
      POST: guarded(ctx, async (req: BunRequest<'/api/apps/:key/trust'>) => {
        if (!ctx.launcher) throw new StripbayError('invalid', 'This server launches no agent');
        return json({ opened: await openToTrust(ctx.store, ctx.launcher, ctx.terminals, req.params.key) });
      }),
    },
    '/api/apps/:key/briefs': {
      GET: guarded(ctx, (req: BriefsRequest) => json(listTicketBriefs(ctx.store, req.params.key))),
    },
  };
}

function listedApps(ctx: ServerContext): ListedApp[] {
  const apps = listAppsWithCounts(ctx.store, workingByApp(ctx.store, ctx.live()));
  return apps.map((app) => ({ ...app, setup: ctx.setups?.of(app.key) ?? null }));
}
