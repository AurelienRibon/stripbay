import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { StripbayError } from '../core/errors';
import { appExecutable, packagedBinary, registerApp, unregisterApp } from '../desktop/app';
import { run } from './run';
import { named } from './steps';
import { short, type Deployment } from './updater';

// Stripbay.app as the owner runs it: the package built from the owner's main checkout (build:app --follow-main),
// which git updates instead of Sparkle. Each new commit gives a new app, built aside and proven to start on the
// owner's data before it takes the place of the one in service. A build or a binary that fails leaves the app in
// service as it is.
//
//   new commit ─▶ build aside ─▶ its binary starts on the database ─▶ swap the apps ─▶ the server restarts on it

export interface AppUpdateSteps {
  build(): Promise<string>; // the new app, signed, resolves to what the build said
  preflight(): Promise<void>; // its binary loads the server and upgrades the database
  swap(): Promise<void>; // the new app takes the place of the one in service
  restart(): Promise<void>; // the real one never returns: the process is replaced
}

// The commit in service is the one the binary was built from: an app left off while its checkout moved is rebuilt
// at its first check, and so is one whose checkout moved while it was being built.
export function appDeployment(builtFrom: string, steps: AppUpdateSteps): Deployment {
  return {
    inService: async () => builtFrom,
    async bringIntoService(_from, to, note) {
      note('action', 'Built Stripbay.app', await steps.build());
      await steps.preflight();
      await steps.swap();
      note(
        'action',
        `Restarting on ${short(to)}`,
        'The new app is in place: its server starts on the database it upgraded.',
      );
      await steps.restart();
    },
  };
}

// The real steps for the app at `app`, which follows `checkout`, on the data of `home`. The new app is built next to
// it, on the same disk: the swap is two renames.
export function appUpdateSteps(
  checkout: string,
  app: string,
  home: string,
  restart: () => Promise<void>,
): AppUpdateSteps {
  const aside = join(dirname(app), ASIDE);
  const next = join(aside, basename(app));
  return {
    async build() {
      await discard(aside);
      return discardOnFailure(aside, buildApp(checkout, next));
    },
    preflight: () => discardOnFailure(aside, startsOn(next, home)),
    async swap() {
      await swapApps(next, app);
      await discard(aside);
    },
    restart,
  };
}

const ASIDE = '.stripbay-update';

// With the build script and the lockfiles of the commit to bring into service, and the bun of the owner's shell.
async function buildApp(checkout: string, out: string): Promise<string> {
  const bun = Bun.which('bun', { PATH: process.env.PATH ?? '' });
  if (!bun) throw new StripbayError('failed', 'Stripbay.app does not build: no bun in the PATH of your shell');
  const build = [bun, 'scripts/build-app.ts', '--follow-main', '--out', out];
  return named('Stripbay.app does not build', run(build, checkout));
}

// The updater's dry run, before the server in service stops.
async function startsOn(app: string, home: string): Promise<void> {
  const preflight = [packagedBinary(app), 'serve', '--preflight'];
  await named('the new app does not start', run(preflight, home, { STRIPBAY_HOME: home }));
}

// Two renames in one folder: whichever moment the app is looked at, it is whole. The binary in service runs on from
// the previous app until the restart, and the menu bar host until its window is quit: the previous app stays aside
// meanwhile, under a name of its own, as a host may still run from the one an earlier swap set aside.
async function swapApps(next: string, app: string): Promise<void> {
  const previous = join(dirname(next), `previous-${Date.now()}-${basename(app)}`);
  await unregisterApp(next);
  if (existsSync(app)) renameSync(app, previous);
  try {
    renameSync(next, app);
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, app);
    throw error;
  }
  await registerApp(app);
}

// The apps aside carry the identifier of the one in service: macOS forgets them, then they go, but for one a process
// still runs. macOS refuses the microphone to a process whose executable is gone from the disk, so dictation would
// record silence in the window of a menu bar host whose app was removed.
async function discard(aside: string): Promise<void> {
  if (!existsSync(aside)) return;
  for (const entry of readdirSync(aside)) {
    const path = join(aside, entry);
    if (entry.endsWith('.app')) await unregisterApp(path);
    if (!(await running(path))) rmSync(path, { recursive: true, force: true });
  }
  if (readdirSync(aside).length === 0) rmSync(aside, { recursive: true, force: true });
}

// A process runs the executable of the app: lsof finds it wherever the app was moved since.
async function running(bundle: string): Promise<boolean> {
  const pids = await run(['lsof', '-t', appExecutable(bundle)], dirname(bundle)).catch(() => '');
  return pids.trim() !== '';
}

async function discardOnFailure<T>(aside: string, work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    await discard(aside);
    throw error;
  }
}
