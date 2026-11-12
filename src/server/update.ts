import { statSync } from 'node:fs';
import { join } from 'node:path';
import { isLaunchdJob } from '../service/launchd';
import { guarded, json, type ServerContext } from './http';
import type { RunningServer } from './main';
import { spawnServer } from './spawn';

// GET: where the server stands with origin/main, null when it does not follow it. POST: check now.
export function updateRoutes(ctx: ServerContext) {
  return {
    '/api/update': {
      GET: guarded(ctx, () => json(ctx.updater?.status() ?? null)),
      POST: guarded(ctx, async () => {
        await ctx.updater?.check();
        return json(ctx.updater?.status() ?? null);
      }),
    },
  };
}

// Names the build of the UI in service: it changes with every new build, and open pages reload on it.
// Empty when the UI is not built.
export function uiVersion(webDist: string): string {
  try {
    const index = statSync(join(webDist, 'index.html'));
    return `${Math.round(index.mtimeMs)}-${index.size}`;
  } catch {
    return '';
  }
}

// Replaces this process by one running the code now on disk, on the same port. launchd starts its job
// again by itself; any other server starts its successor before leaving.
export async function relaunch(server: RunningServer, home: string): Promise<never> {
  console.log('Restarting on the new version');
  await server.stop();
  if (!isLaunchdJob()) spawnServer(home, server.port);
  process.exit(0);
}
