import type { Store } from '../core/db';
import { listenersSignature } from '../core/listeners';
import type { ChangeHub } from './changes';

// A listening process that is killed cannot say it stopped: the pages are told whenever the set of listeners
// changes, so the dot of an agent goes out within seconds.
export function watchListeners(store: Store, changes: ChangeHub, intervalMs = 2000): () => void {
  let known = listenersSignature(store);
  const timer = setInterval(() => {
    const current = listenersSignature(store);
    if (current === known) return;
    known = current;
    changes.notify();
  }, intervalMs);
  return () => clearInterval(timer);
}
