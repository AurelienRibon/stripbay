import { nextTick, watch, type Ref, type WatchSource } from 'vue';

// An element that what comes and goes beside it pushes glides to its new place rather than jumping there. `source`
// changes when its neighbours do. Its place is read in the row it shares with them: the row moving, or the page
// scrolling meanwhile (a comment sent takes it down to its end), pushes nothing. A glide as long as that scroll would
// stretch the page below its content, and a page that follows its end would follow it there, into the blank.
// Pushed again on the way, it starts over from where it is. With reduced motion, it is there at once.

const MS = 220;
const EASE = 'cubic-bezier(0.45, 0, 0.2, 1)';

interface Place {
  x: number;
  y: number;
}

export function usePlaceGlide(el: Readonly<Ref<HTMLElement | undefined>>, source: WatchSource): void {
  let running: Animation | undefined;
  // Read as `source` changes, before any component updates its DOM: the neighbours may be drawn by a parent, which
  // updates first. That place is the one being left.
  watch(source, () => void glideFrom(el.value && placeInRow(el.value)), { flush: 'sync' });

  async function glideFrom(left: Place | undefined): Promise<void> {
    if (!left || still()) return;
    await nextTick();
    const node = el.value;
    if (!node) return;
    running?.cancel(); // a glide still going would shift the place being measured
    const now = placeInRow(node);
    const [x, y] = [left.x - now.x, left.y - now.y];
    if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) return;
    running = node.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], { duration: MS, easing: EASE });
  }
}

// From the corner of its row, wherever the row is on screen.
function placeInRow(el: HTMLElement): Place {
  const box = el.getBoundingClientRect();
  const row = rowOf(el).getBoundingClientRect();
  return { x: box.left - row.left, y: box.top - row.top };
}

// The closest ancestor that holds more than the element: wrappers of its own (the target of its tooltip) move with it.
function rowOf(el: HTMLElement): Element {
  let node: Element = el;
  while (node.parentElement?.childElementCount === 1) node = node.parentElement;
  return node.parentElement ?? document.documentElement;
}

function still(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
