import pkg from '../../package.json';
import { builtCommit } from '../binary/embedded';
import type { About } from '../core/types';
import { buildNumber } from '../desktop/app';
import { isLaunchdJob } from '../service/launchd';
import { short } from '../update/updater';
import { guarded, json, type ServerContext } from './http';
import type { RunningServer } from './main';
import { spawnServer } from './spawn';

// /api/update, GET: where the server stands with origin/main, null when it does not follow it. POST: checks now, and
// answers once the check knows: up to date, blocked, failed, or an update underway, which may end in a restart no
// request can wait for. /api/about: what runs, and what keeps it up to date.
export function updateRoutes(ctx: ServerContext) {
  return {
    '/api/update': {
      GET: guarded(ctx, () => json(ctx.updater?.status() ?? null)),
      POST: guarded(ctx, async () => json((await ctx.updater?.checkNow()) ?? null), { writes: false }),
    },
    '/api/about': {
      GET: guarded(ctx, () => json(about(ctx))),
    },
  };
}

// Replaces this process by one running the code now on disk, on the same port. launchd starts its job
// again by itself; any other server starts its successor before leaving. A request that will not end
// does not hold the restart back: leaving frees the port anyway.
export async function relaunch(server: RunningServer, home: string): Promise<never> {
  await Promise.race([server.stop(), Bun.sleep(STOP_TIMEOUT_MS)]);
  if (!isLaunchdJob()) spawnServer(home, server.port);
  process.exit(0);
}

const STOP_TIMEOUT_MS = 2000;

// The commit in service is the updater's when it follows main: from the sources, a change to the UI alone is served
// without a restart.
function about(ctx: ServerContext): About {
  const served = ctx.updater?.status().commit;
  return {
    version: pkg.version,
    build: buildNumber(pkg.version),
    commit: served ? short(served) : builtCommit(),
    updates: ctx.updater ? 'git' : ctx.sparkle ? 'sparkle' : null,
  };
}
