import { nextTick, watch, type Ref, type WatchSource } from 'vue';

// An element that what comes and goes beside it pushes glides to its new place rather than jumping there. `source`
// changes when its neighbours do. Pushed again on the way, it starts over from where it is. With reduced motion,
// it is there at once.

const MS = 220;
const EASE = 'cubic-bezier(0.45, 0, 0.2, 1)';

export function usePlaceGlide(el: Readonly<Ref<HTMLElement | undefined>>, source: WatchSource): void {
  let running: Animation | undefined;
  // Read as `source` changes, before any component updates its DOM: the neighbours may be drawn by a parent, which
  // updates first. That place is the one being left.
  watch(source, () => void glideFrom(el.value?.getBoundingClientRect()), { flush: 'sync' });

  async function glideFrom(left: DOMRect | undefined): Promise<void> {
    if (!left || still()) return;
    await nextTick();
    const node = el.value;
    if (!node) return;
    running?.cancel(); // a glide still going would shift the place being measured
    const now = node.getBoundingClientRect();
    const [x, y] = [left.left - now.left, left.top - now.top];
    if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) return;
    running = node.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], { duration: MS, easing: EASE });
  }
}

function still(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
