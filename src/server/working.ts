import { workingByApp } from '../core/agents';
import type { Store } from '../core/db';
import type { LiveMap } from '../core/live';
import type { ChangeHub } from './changes';

// An agent starting or ending a turn writes nothing in the database: the pages are told whenever the number of
// agents at work in an app changes, so the sidebar counts them live. Returns how to stop.
export function watchWorking(store: Store, changes: ChangeHub, live: () => LiveMap, intervalMs = 3000): () => void {
  const timer = setInterval(workingCheck(store, changes, live), intervalMs);
  return () => clearInterval(timer);
}

// One look at the agents at work: the pages are told only when a count changed since the last look.
export function workingCheck(store: Store, changes: ChangeHub, live: () => LiveMap): () => void {
  let known = signature(workingByApp(store, live()));
  return () => {
    const current = signature(workingByApp(store, live()));
    if (current === known) return;
    known = current;
    changes.notify();
  };
}

function signature(working: Map<string, number>): string {
  return [...working]
    .map(([app, count]) => `${app}:${count}`)
    .sort()
    .join(' ');
}
