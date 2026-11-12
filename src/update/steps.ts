import { existsSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { CommandError, run } from './run';
import type { UpdateSteps } from './updater';

// How a Docket checkout is brought into service, with the bun that runs the server.
export function updateSteps(root: string, home: string, restart: () => Promise<void>): UpdateSteps {
  const bun = process.execPath;
  const web = join(root, 'web');
  return {
    // The lockfile is the truth: installing never leaves the checkout modified.
    async install(where) {
      const dir = where === 'root' ? root : web;
      await named('the dependencies do not install', run([bun, 'install', '--frozen-lockfile'], dir));
    },
    async buildWeb() {
      await named('the UI does not build', buildInto(bun, web, join(web, 'dist')));
    },
    // The new code imports, opens the data dir and upgrades its schema, all before the old server stops.
    async preflight() {
      const main = join(root, 'src/server/main.ts');
      await named(
        'the new server does not start',
        run([bun, '--no-env-file', main, PREFLIGHT], root, { DOCKET_HOME: home }),
      );
    },
    restart,
  };
}

export const PREFLIGHT = '--preflight';

// Vite empties its output directory first, so it builds aside (in the ignored node_modules) and the
// result replaces the UI in service only once it is whole.
async function buildInto(bun: string, web: string, dist: string): Promise<void> {
  const next = join(web, 'node_modules/.docket-dist');
  const previous = `${next}-previous`;
  rmSync(next, { recursive: true, force: true });
  await run([bun, '--bun', 'run', 'build', '--outDir', next, '--emptyOutDir'], web);
  rmSync(previous, { recursive: true, force: true });
  if (existsSync(dist)) renameSync(dist, previous);
  renameSync(next, dist);
  rmSync(previous, { recursive: true, force: true });
}

// Says which step failed, and leaves all its command wrote in the server log.
async function named(what: string, work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    console.error(`Update: ${what}\n${error.output}`);
    throw new Error(`${what}: ${error.message}`);
  }
}
