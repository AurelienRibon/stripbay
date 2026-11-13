import { statSync } from 'node:fs';
import { join } from 'node:path';
import { isLaunchdJob } from '../service/launchd';
import { guarded, json, type ServerContext } from './http';
import type { RunningServer } from './main';
import { spawnServer } from './spawn';

// GET: where the server stands with origin/main, null when it does not follow it. POST: check now,
// without waiting for the outcome: an update may end in a restart, which no request can wait for.
export function updateRoutes(ctx: ServerContext) {
  return {
    '/api/update': {
      GET: guarded(ctx, () => json(ctx.updater?.status() ?? null)),
      POST: guarded(ctx, () => {
        void ctx.updater?.check();
        return json(ctx.updater?.status() ?? null);
      }),
    },
  };
}

// Names the build of the UI in service: it changes with every new build, and open pages offer to reload.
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
// again by itself; any other server starts its successor before leaving. A request that will not end
// does not hold the restart back: leaving frees the port anyway.
export async function relaunch(server: RunningServer, home: string): Promise<never> {
  console.log('Restarting on the new version');
  await Promise.race([server.stop(), Bun.sleep(STOP_TIMEOUT_MS)]);
  if (!isLaunchdJob()) spawnServer(home, server.port);
  process.exit(0);
}

const STOP_TIMEOUT_MS = 2000;
