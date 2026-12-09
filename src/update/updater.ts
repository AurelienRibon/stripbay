import { nowIso } from '../core/db';
import { failureDetail, type JournalNote } from '../core/stripbay-journal';
import type { JournalKind, UpdateStatus } from '../core/types';
import { changedPaths, commitsBetween, headOf, holdCheckout, type PullHere } from './checkout';

// Keeps the running server on origin/main: when the main branch moves, the checkout is fast-forwarded, then the new
// commit is brought into service, by the sources or by a new Stripbay.app (app-update.ts).
export interface Updater {
  status(): UpdateStatus;
  check(): Promise<void>; // looks for an update now; never settles when the update ends in a restart
  // Looks for an update now, and answers as soon as it knows: up to date, blocked, failed, or an update underway, which
  // goes on without it.
  checkNow(): Promise<UpdateStatus>;
  stop(): void;
}

// How the commits of main come into service: the commit in service when the server starts, and how a new one
// takes its place. Bringing one in rejects with a one-line reason, and all its command said as the detail.
export interface Deployment {
  inService(): Promise<string>;
  bringIntoService(from: string, to: string, note: Note): Promise<void>;
}

// What running from the sources takes to bring a commit into service. The install and the build resolve to what
// their command said.
export interface UpdateSteps {
  install(where: 'root' | 'web'): Promise<string>;
  buildWeb(): Promise<string>; // leaves the UI in service untouched when it fails
  preflight(): Promise<void>; // proves the new server code starts, and upgrades the database
  restart(): Promise<void>; // the real one never returns: the process is replaced
}

export interface UpdaterHooks {
  onChange: () => void; // the status changed
  journal: (note: JournalNote) => void; // each step taken, and what stops the update
  onChecked?: () => void; // a check is over
}

export const UPDATE_EVERY_MS = 60_000;
const ROOT_DEPS = ['package.json', 'bun.lock'];
const WEB_DEPS = ['web/package.json', 'web/bun.lock'];

export function startUpdater(
  root: string,
  deployment: Deployment,
  { onChange, journal, onChecked = () => {} }: UpdaterHooks,
  everyMs = UPDATE_EVERY_MS,
): Updater {
  let served = ''; // the commit this process has in service
  let failed: string | null = null; // a commit that could not be brought into service: not tried again
  let status: UpdateStatus = { state: 'current', message: '', commit: served, checkedAt: null };
  let running: Promise<void> | null = null;
  const waiting: ((status: UpdateStatus) => void)[] = []; // checkNow() callers, answered at the next outcome
  const answer = (): void => {
    for (const resolve of waiting.splice(0)) resolve(status);
  };
  const note: Note = (kind, title, detail = '') => journal({ source: 'update', kind, title, detail });

  // A blocked update is journaled when it starts being blocked, or for another reason: not at every check.
  const set = (state: UpdateStatus['state'], message = ''): void => {
    const first = status.checkedAt === null;
    const changed = status.state !== state || status.message !== message || status.commit !== served;
    status = { state, message, commit: served, checkedAt: nowIso() };
    if (changed && !(first && state === 'current')) onChange(); // starting up to date is no news
    if (changed && state === 'blocked') note('problem', `Update blocked: ${message}`);
    answer();
  };

  // Whoever moved the checkout, this pull or someone else, the new commit is brought into service. Nothing else
  // here moves the checkout meanwhile: a pull after a merge waits, and its commit comes next.
  const update = (): Promise<void> => holdCheckout(root, updateNow);
  const updateNow = async (pullHere: PullHere): Promise<void> => {
    served ||= await deployment.inService();
    const pull = await pullHere((output) => note('problem', 'Could not fetch origin/main', output));
    if ('why' in pull) return set('blocked', pull.why);
    const head = await headOf(root);
    if (head === served) return set('current');
    if (head === failed) return;
    set('updating');
    failed = head;
    note('action', `New version on main: ${short(head)}`, await commitsBetween(root, served, head));
    try {
      await deployment.bringIntoService(served, head, note);
      served = head;
      failed = null;
      set('current');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      note('problem', `Update to ${short(head)} failed: ${message}`, failureDetail(error));
      set('failed', message);
    }
  };

  // One at a time: a check asked while one runs gets that one. It never rejects.
  const check = (): Promise<void> =>
    (running ??= update()
      .catch((error: unknown) => note('problem', 'Update check failed', failureDetail(error)))
      .finally(() => {
        running = null;
        answer();
        onChecked();
      }));
  const checkNow = (): Promise<UpdateStatus> => {
    if (status.state === 'updating') return Promise.resolve(status);
    const { promise, resolve } = Promise.withResolvers<UpdateStatus>();
    waiting.push(resolve);
    void check();
    return promise;
  };
  const timer = setInterval(() => void check(), everyMs);
  void check();

  return { status: () => status, check, checkNow, stop: () => clearInterval(timer) };
}

export type Note = (kind: JournalKind, title: string, detail?: string) => void;

// A server run from the checkout: what is checked out is in service, once it is built.
export function sourcesDeployment(root: string, steps: UpdateSteps): Deployment {
  return {
    inService: () => headOf(root),
    bringIntoService: (from, to, note) => bringSourcesIntoService(root, steps, from, to, note),
  };
}

// Does only what the commits between `from` and `to` call for, and journals each step. The UI imports its types
// and rules from src/core, so a change there rebuilds it too.
async function bringSourcesIntoService(
  root: string,
  steps: UpdateSteps,
  from: string,
  to: string,
  note: Note,
): Promise<void> {
  const paths = await changedPaths(root, from, to);
  const touched = (...prefixes: string[]) => paths.some((path) => prefixes.some((prefix) => path.startsWith(prefix)));
  const rootDeps = paths.some((path) => ROOT_DEPS.includes(path));
  if (rootDeps) note('action', 'Installed the dependencies', await steps.install('root'));
  if (paths.some((path) => WEB_DEPS.includes(path)))
    note('action', 'Installed the dependencies of the UI', await steps.install('web'));
  if (touched('web/', 'src/core/')) note('action', 'Built the UI', await steps.buildWeb());
  if (!touched('src/') && !rootDeps) return note('action', `In service: ${short(to)}`);
  await steps.preflight();
  note('action', `Restarting on ${short(to)}`, 'The new server code starts, and the database is ready for it.');
  await steps.restart();
}

export function short(commit: string): string {
  return commit.slice(0, 7);
}
