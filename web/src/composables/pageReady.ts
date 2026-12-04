import { computed, onScopeDispose, shallowReactive, watch } from 'vue';

// A page says when it has what it shows. Page transitions and the scroll restored on Back wait for it: the page
// appears whole, rather than as skeletons that fill in a moment later. Never longer than MAX_WAIT_MS: a slow
// server still gets its skeletons.

export const MAX_WAIT_MS = 300;

const pages = shallowReactive(new Set<() => boolean>());
const allReady = computed(() => [...pages].every((ready) => ready()));

// From a page's setup: `ready` turns true once the page has its data.
export function holdPage(ready: () => boolean): void {
  pages.add(ready);
  onScopeDispose(() => pages.delete(ready));
}

// Resolves once every page on screen has its data, and shows it.
export function pageReady(): Promise<void> {
  if (allReady.value) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, MAX_WAIT_MS);
    const stop = watch(allReady, (ready) => ready && done(), { flush: 'post' });

    function done(): void {
      clearTimeout(timer);
      stop();
      resolve();
    }
  });
}
