import { nowIso } from '../core/db';
import type { UpdateStatus } from '../core/types';
import { changedPaths, headOf, pullMain } from './checkout';

// Keeps the running server on origin/main: when the main branch moves, the checkout is fast-forwarded,
// then whatever the new commits touched is brought into service.
export interface Updater {
  status(): UpdateStatus;
  check(): Promise<void>; // looks for an update now; never settles when the update ends in a restart
  stop(): void;
}

// What bringing a commit into service takes. Each step rejects with a one-line reason.
export interface UpdateSteps {
  install(where: 'root' | 'web'): Promise<void>;
  buildWeb(): Promise<void>; // leaves the UI in service untouched when it fails
  preflight(): Promise<void>; // proves the new server code starts, and upgrades the database
  restart(): Promise<void>; // the real one never returns: the process is replaced
}

const CHECK_EVERY_MS = 60_000;
const ROOT_DEPS = ['package.json', 'bun.lock'];
const WEB_DEPS = ['web/package.json', 'web/bun.lock'];

export function startUpdater(
  root: string,
  steps: UpdateSteps,
  onChange: () => void,
  everyMs = CHECK_EVERY_MS,
): Updater {
  let served = ''; // the commit this process has in service: the one checked out when it started
  let failed: string | null = null; // a commit that could not be brought into service: not tried again
  let status: UpdateStatus = { state: 'current', message: '', commit: served, checkedAt: null };
  let running: Promise<void> | null = null;

  const set = (state: UpdateStatus['state'], message = ''): void => {
    const first = status.checkedAt === null;
    const changed = status.state !== state || status.message !== message || status.commit !== served;
    status = { state, message, commit: served, checkedAt: nowIso() };
    if (changed && !(first && state === 'current')) onChange(); // starting up to date is no news
  };

  // Whoever moved the checkout, this pull or someone else, the new commit is brought into service.
  const update = async (): Promise<void> => {
    served ||= await headOf(root);
    const blocker = await pullMain(root);
    if (blocker) return set('blocked', blocker);
    const head = await headOf(root);
    if (head === served) return set('current');
    if (head === failed) return;
    set('updating');
    failed = head;
    try {
      await bringIntoService(root, steps, served, head);
      served = head;
      failed = null;
      set('current');
    } catch (error) {
      set('failed', error instanceof Error ? error.message : String(error));
    }
  };

  // One at a time: a check asked while one runs gets that one. It never rejects.
  const check = (): Promise<void> =>
    (running ??= update()
      .catch((error: unknown) => console.error('Update check failed:', error))
      .finally(() => (running = null)));
  const timer = setInterval(() => void check(), everyMs);
  void check();

  return { status: () => status, check, stop: () => clearInterval(timer) };
}

// Does only what the commits between `from` and `to` call for. The UI imports its types and rules from
// src/core, so a change there rebuilds it too.
async function bringIntoService(root: string, steps: UpdateSteps, from: string, to: string): Promise<void> {
  const paths = await changedPaths(root, from, to);
  const touched = (...prefixes: string[]) => paths.some((path) => prefixes.some((prefix) => path.startsWith(prefix)));
  const rootDeps = paths.some((path) => ROOT_DEPS.includes(path));
  if (rootDeps) await steps.install('root');
  if (paths.some((path) => WEB_DEPS.includes(path))) await steps.install('web');
  if (touched('web/', 'src/core/')) await steps.buildWeb();
  if (!touched('src/') && !rootDeps) return;
  await steps.preflight();
  await steps.restart();
}
