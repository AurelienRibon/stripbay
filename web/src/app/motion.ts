import { watch, type WatchSource } from 'vue';
import { MS } from './glide';

// Transition hooks of the page of an app: a section or a row grows in from nothing and shrinks out to nothing, a
// block glides to its new height, so what is below glides rather than jumps. An element on its way out is marked:
// flights do not aim at it. Out of sight, nothing animates: unfolding a long Closed only moves what can be seen.
// With reduced motion, everything cuts.

const EASE = 'cubic-bezier(0.45, 0, 0.2, 1)';
// A landing takes its time, the eye has nothing else to follow. Its animations in AppRail.vue keep to these, in ms.
export const LANDING_MS = { open: 600, total: 4800 };

export function growIn(el: Element, done: () => void, duration = MS.open): void {
  const box = el.getBoundingClientRect();
  if (inSight(box) && !still()) resize(el, 0, box.height, duration, done);
  else done();
}

// A move the owner just made, on top of his last moves: its place opens, dashed, the row drops into it and holds a
// color a moment. The `landing` class plays it, for as long as its animations in AppRail.vue last.
export function landIn(el: Element, done: () => void): void {
  const box = el.getBoundingClientRect();
  if (!inSight(box) || still()) return done();
  el.classList.add('landing');
  setTimeout(() => el.classList.remove('landing'), LANDING_MS.total);
  resize(el, 0, box.height, LANDING_MS.open, done);
}

export function shrinkOut(el: Element, done: () => void): void {
  el.setAttribute('data-leaving', '');
  const box = el.getBoundingClientRect();
  if (inSight(box) && !still()) resize(el, box.height, 0, MS.close, done);
  else done();
}

// From a component's setup: the element glides from the height it had to the one it takes when `source` changes.
// Changed again on the way, it starts over from where it is. Coming or going, its own transition sizes it.
export function useHeightGlide(el: () => HTMLElement | null | undefined, source: WatchSource): void {
  let from = 0;
  watch(source, () => (from = el()?.offsetHeight ?? 0), { flush: 'pre' });
  watch(
    source,
    () => {
      const node = el();
      if (node) glideFrom(node, from);
    },
    { flush: 'post' },
  );
}

// The element glides from the height it had, `from`, to the one it has now.
export function glideFrom(el: HTMLElement, from: number): void {
  if (!from) return;
  resizes.get(el)?.cancel();
  const to = el.offsetHeight;
  if (to !== from && inSight(el.getBoundingClientRect()) && !still()) resize(el, from, to, MS.open);
}

function inSight(box: DOMRect): boolean {
  return box.bottom > 0 && box.top < window.innerHeight;
}

function still(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function resize(el: Element, from: number, to: number, duration: number, done = () => {}): void {
  el.classList.add('resizing'); // clips what does not fit yet
  const animation = el.animate(
    [
      { height: `${from}px`, opacity: from ? 1 : 0 },
      { height: `${to}px`, opacity: to ? 1 : 0 },
    ],
    { duration, easing: EASE },
  );
  resizes.set(el, animation);
  void animation.finished
    .catch(() => undefined)
    .then(() => {
      if (resizes.get(el) === animation) {
        resizes.delete(el);
        el.classList.remove('resizing');
      }
      done();
    });
}

const resizes = new WeakMap<Element, Animation>(); // the height animation of each element, its last one
