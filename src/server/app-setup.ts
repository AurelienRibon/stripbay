import { appSetup } from '../core/app-setup';
import { listApps } from '../core/apps';
import type { Store } from '../core/db';
import type { AgentLauncher } from '../core/launch';
import type { App, AppSetup } from '../core/types';
import type { ChangeHub } from './changes';

export interface SetupWatch {
  of(appKey: string): AppSetup | null;
  check(): Promise<void>; // every app, now
  stop(): void;
}

export const SETUP_EVERY_MS = 60_000;
// An app with something left: the owner answers Claude Code in a terminal, and its page follows.
const LEFT_EVERY_MS = 2000;

// Knows what each app has left before an agent can start in it. Every app is looked at each minute and as soon as one
// is made or changes folder, those with something left every 2 seconds.
export function watchSetups(
  store: Store,
  launcher: AgentLauncher,
  changes: ChangeHub,
  onRun: () => void = () => {},
): SetupWatch {
  let setups = new Map<string, AppSetup>();
  let folders = '';
  let queue = Promise.resolve();
  const look = async (isDue: (app: App) => boolean) => {
    const next = new Map<string, AppSetup>();
    for (const app of listApps(store)) {
      const before = setups.get(app.key) ?? null;
      const setup = isDue(app) ? await appSetup(app, launcher, before) : before;
      if (setup) next.set(app.key, setup);
    }
    const changed = JSON.stringify([...next]) !== JSON.stringify([...setups]);
    setups = next;
    if (changed) changes.notify();
  };
  // One look at a time: a slower one, started before, would bring back what it saw then.
  const run = (isDue: (app: App) => boolean) =>
    (queue = queue
      .then(() => look(isDue))
      .catch((error: unknown) => console.error('Could not check the setup of the apps:', error)));
  const check = async () => {
    folders = foldersOf(store);
    await run(() => true);
    onRun();
  };
  void check();
  const unsubscribe = changes.subscribe(() => {
    if (foldersOf(store) !== folders) void check();
  });
  const all = setInterval(() => void check(), SETUP_EVERY_MS);
  const left = setInterval(() => {
    if (setups.size) void run((app) => setups.has(app.key));
  }, LEFT_EVERY_MS);
  return {
    of: (appKey) => setups.get(appKey) ?? null,
    check,
    stop: () => {
      unsubscribe();
      clearInterval(all);
      clearInterval(left);
    },
  };
}

function foldersOf(store: Store): string {
  return JSON.stringify(listApps(store).map((app) => [app.key, app.paths]));
}
