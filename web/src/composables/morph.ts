import { nextTick, watch, type Ref, type WatchSource } from 'vue';

// A block whose content changes in place glides from its height to the new one rather than jumping to it, so what
// is below moves smoothly. What does not fit yet is clipped meanwhile. Out of sight or with reduced motion, it
// takes its new height at once.

const MS = 420;
const EASE = 'cubic-bezier(0.45, 0, 0.2, 1)';
const CLIPPED = 'inset(0)';

export function useHeightMorph(el: Readonly<Ref<HTMLElement | undefined>>, source: WatchSource): void {
  let running: Animation | undefined;
  // A watcher runs before the component updates its DOM: the height read first is the one being left.
  watch(source, async () => {
    const box = el.value;
    if (!box || still() || !inSight(box)) return;
    const from = box.offsetHeight;
    await nextTick();
    running?.cancel(); // a glide still going would hold the height being measured
    const to = box.offsetHeight;
    if (to === from) return;
    running = box.animate(
      [
        { height: `${from}px`, clipPath: CLIPPED },
        { height: `${to}px`, clipPath: CLIPPED },
      ],
      { duration: MS, easing: EASE },
    );
  });
}

function inSight(el: HTMLElement): boolean {
  const box = el.getBoundingClientRect();
  return box.bottom > 0 && box.top < window.innerHeight;
}

function still(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
