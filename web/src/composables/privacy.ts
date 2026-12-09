import { computed, readonly, ref } from 'vue';
import type { AppWithCounts } from '../../../src/core/types';
import { appOfTicketId, apps } from './apps';

// "Hide private apps", for screenshots: while it is on, nothing of a private app reaches the screen.
// Views read apps, tickets, activity and sessions through here. While hiding, only apps known to be
// public pass, so data arriving before the app list stays hidden too.

const STORAGE_KEY = 'stripbay-hide-private';

const hideRef = ref(localStorage.getItem(STORAGE_KEY) === 'true');

export const hidePrivate = readonly(hideRef);

export function setHidePrivate(hide: boolean): void {
  hideRef.value = hide;
  localStorage.setItem(STORAGE_KEY, String(hide));
}

export const visibleApps = computed(() => (apps.data.value ?? []).filter((app) => !hideRef.value || !app.private));

export const visibleAppsByKey = computed(() => new Map(visibleApps.value.map((app) => [app.key, app])));

// The apps are known and none shows: Stripbay before its first app, as far as the screen goes.
export const noAppShown = computed(() => apps.data.value !== undefined && !visibleApps.value.length);

// The prefixes of the visible apps' ticket ids, former ones too. The same array while they stay the same: a
// refresh of the counts re-renders no markdown.
export const visibleTicketPrefixes = computed<readonly string[]>((previous) => {
  const prefixes = visibleApps.value.flatMap((app) => [app.prefix, ...app.formerPrefixes]).sort();
  return previous?.join() === prefixes.join() ? previous : prefixes;
});

// A ticket or an activity item.
export function isVisible(item: { app: string }): boolean {
  return !hideRef.value || visibleAppsByKey.value.has(item.app);
}

export function visibleAppOfTicketId(ticketId: string): AppWithCounts | undefined {
  const app = appOfTicketId(ticketId);
  return app && visibleAppsByKey.value.get(app.key);
}

// While hiding, a session shows only inside a directory of a public app (the longest registered path
// wins, as when the CLI infers the app): personal work often runs where no app is registered.
export function isVisibleSession(session: { cwd: string }): boolean {
  if (!hideRef.value) return true;
  const app = appOfDirectory(session.cwd);
  return app !== undefined && !app.private;
}

// Toggling in another tab applies here too: no tab left showing private apps by mistake.
window.addEventListener('storage', (event) => {
  if (event.key === STORAGE_KEY) hideRef.value = event.newValue === 'true';
});

function appOfDirectory(dir: string): AppWithCounts | undefined {
  let best: { app: AppWithCounts; length: number } | undefined;
  for (const app of apps.data.value ?? []) {
    for (const path of app.paths) {
      const inside = dir === path || dir.startsWith(path.endsWith('/') ? path : `${path}/`);
      if (inside && (!best || path.length > best.length)) best = { app, length: path.length };
    }
  }
  return best?.app;
}
