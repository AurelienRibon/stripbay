import { watch, type WatchSource } from 'vue';
import { MS } from './glide';

// Transition hooks of the ticket list and of the column beside it: a section or a row grows in from nothing and
// shrinks out to nothing, a block glides to its new height, so what is below glides rather than jumps. An element
// on its way out is marked: flights do not aim at it. Out of sight, nothing animates: unfolding a long Closed only
// moves what can be seen. With reduced motion, everything cuts.

const EASE = 'cubic-bezier(0.45, 0, 0.2, 1)';
const SETTLE_MS = 200;
const RISE_STAGGER_MS = 4;

export function growIn(el: Element, done: () => void): void {
  const box = el.getBoundingClientRect();
  if (inSight(box) && !still()) resize(el, 0, box.height, MS.open, done);
  else done();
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
      if (!node || !from) return;
      resizes.get(node)?.cancel();
      const to = node.offsetHeight;
      if (to !== from && inSight(node.getBoundingClientRect()) && !still()) resize(node, from, to, MS.open);
    },
    { flush: 'post' },
  );
}

// Content replaced in place settles in: it comes down a few pixels as it fades in.
export function settleIn(el: HTMLElement): void {
  if (still()) return;
  el.animate(
    [
      { opacity: 0, transform: 'translateY(-4px)' },
      { opacity: 1, transform: 'none' },
    ],
    {
      duration: SETTLE_MS,
      easing: 'cubic-bezier(0.16, 1, 0.3, 1)', // --ease-out
    },
  );
}

// Parts of a chart drawn anew rise from under their baseline (they sit in a clipping box), one after the other.
export function riseIn(parts: Element[]): void {
  if (still()) return;
  parts.forEach((part, index) => {
    const to = getComputedStyle(part).transform;
    part.animate([{ transform: 'translateY(100%)' }, { transform: to }], {
      duration: MS.open,
      delay: index * RISE_STAGGER_MS,
      easing: EASE,
      fill: 'backwards',
    });
  });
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
