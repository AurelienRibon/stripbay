import { nextTick, watch, type Ref, type WatchSource } from 'vue';

// A block whose content changes in place glides from its height to the new one rather than jumping to it, so what
// is below moves smoothly. What does not fit yet is clipped meanwhile, for the eye and for the page: content that
// only overflowed would make the page taller at once, and a page that follows its end would jump there. Out of
// sight or with reduced motion, it takes its new height at once. Blocks nested in one another glide together: each
// is measured before any glides, so the outer one is not measured on an inner one still on its way.

const MS = 420;
const EASE = 'cubic-bezier(0.45, 0, 0.2, 1)';
const CLIPPED: Keyframe = { clipPath: 'inset(0)', overflow: 'clip' };

type Block = Readonly<Ref<HTMLElement | undefined>>;

export function useHeightMorph(blocks: Block | Block[], source: WatchSource): void {
  const running = new WeakMap<HTMLElement, Animation>();
  // A watcher runs before the component updates its DOM: the heights read first are the ones being left.
  watch(source, async () => {
    const boxes = [blocks].flat().flatMap((block) => (block.value ? [block.value] : []));
    if (still() || !boxes.some(inSight)) return;
    const left = boxes.map((box) => ({ box, from: heightOf(box) }));
    await nextTick();
    for (const box of boxes) running.get(box)?.cancel(); // a glide still going would hold the height being measured
    const moves = left.map(({ box, from }) => ({ box, from, to: heightOf(box) }));
    for (const { box, from, to } of moves) if (to !== from) running.set(box, glide(box, from, to));
  });
}

function glide(box: HTMLElement, from: number, to: number): Animation {
  return box.animate(
    [
      { height: `${from}px`, ...CLIPPED },
      { height: `${to}px`, ...CLIPPED },
    ],
    { duration: MS, easing: EASE },
  );
}

// To the fraction of a pixel, a rounded height would end the glide on a last small step. Its border box, as the
// glide sets it, whatever a transform of the block or of a parent shows.
function heightOf(box: HTMLElement): number {
  return parseFloat(getComputedStyle(box).height);
}

function inSight(el: HTMLElement): boolean {
  const box = el.getBoundingClientRect();
  return box.bottom > 0 && box.top < window.innerHeight;
}

function still(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
