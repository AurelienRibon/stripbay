import { nextTick } from 'vue';
import { pageTransitionPlaying } from '../composables/pageTransition';

// Transition hooks for a block of the ticket page that leaves or comes back. Leaving, it fades then closes its room
// (margins and the parent's gap included), so what is below glides up rather than jumps; coming back, it opens its
// room then fades in. Out of sight, with reduced motion or while the page itself comes in or goes, it goes or comes at
// once: played through a page transition, its motion shows torn, as a blink. A banner at the top of the ticket that
// changes at once, scrolled past, leaves what is on screen in place (viewHold.ts).

const FADE_MS = 180;
const FOLD_MS = 340;
const FOLD_EASE = 'cubic-bezier(0.45, 0, 0.2, 1)';
const FADED: Keyframe = { opacity: 0, transform: 'scale(0.985)' };
const SHOWN: Keyframe = { opacity: 1, transform: 'none' };
const FADE_AT = FADE_MS / (FADE_MS + FOLD_MS);

export function foldAway(el: Element, done: () => void): void {
  if (!(el instanceof HTMLElement) || !animated(el)) return done();
  const open = openBox(el);
  // The content would spill out of the closing box. Clipped, not hidden: a field typed in during the motion cannot
  // scroll the box to its caret, which would slide the content.
  el.style.overflow = 'clip';
  run(el, done, [
    { ...open, ...SHOWN, easing: 'ease-out' },
    { ...open, ...FADED, offset: FADE_AT, easing: FOLD_EASE },
    { ...closedBox(el), ...FADED },
  ]);
}

// Its room is measured once Vue has rendered what its content changed on mount (a clamped text that shows its
// button), still before anything is painted: measured earlier, the room comes short and the content jumps into place
// once the motion is over.
export function unfold(el: Element, done: () => void): void {
  void nextTick(() => grow(el, done));
}

// In the place of a block that folds away at the same time: its room opens as the other one closes.
export function unfoldInPlace(el: Element, done: () => void): void {
  void nextTick(() => grow(el, done, FADE_MS));
}

function grow(el: Element, done: () => void, delay = 0): void {
  if (!(el instanceof HTMLElement) || !animated(el)) return done();
  const open = openBox(el);
  el.style.overflow = 'clip';
  const opened = () => {
    el.style.overflow = '';
    done();
  };
  const keyframes = [
    { ...closedBox(el), ...FADED, easing: FOLD_EASE },
    { ...open, ...FADED, offset: 1 - FADE_AT, easing: 'ease-out' },
    { ...open, ...SHOWN },
  ];
  run(el, opened, keyframes, delay);
}

function run(el: HTMLElement, done: () => void, keyframes: Keyframe[], delay = 0): void {
  const animation = el.animate(keyframes, { duration: FADE_MS + FOLD_MS, delay, fill: 'backwards' });
  void animation.finished.catch(() => undefined).then(done);
}

function animated(el: HTMLElement): boolean {
  return !still() && !pageTransitionPlaying() && inSight(el.getBoundingClientRect());
}

// Everything that takes vertical room, as it is now: `height` covers padding and border (border-box), to the
// fraction of a pixel.
function openBox(el: HTMLElement): Keyframe {
  const style = getComputedStyle(el);
  return {
    height: style.height,
    marginTop: style.marginTop,
    paddingTop: style.paddingTop,
    paddingBottom: style.paddingBottom,
    borderTopWidth: style.borderTopWidth,
    borderBottomWidth: style.borderBottomWidth,
    marginBottom: style.marginBottom,
  };
}

// A negative margin as deep as the parent's gap takes that gap back too.
function closedBox(el: HTMLElement): Keyframe {
  return {
    height: '0px',
    marginTop: '0px',
    paddingTop: '0px',
    paddingBottom: '0px',
    borderTopWidth: '0px',
    borderBottomWidth: '0px',
    marginBottom: `${-parentGap(el)}px`,
  };
}

function parentGap(el: HTMLElement): number {
  return el.parentElement ? parseFloat(getComputedStyle(el.parentElement).rowGap) || 0 : 0;
}

function inSight(box: DOMRect): boolean {
  return box.bottom > 0 && box.top < window.innerHeight;
}

function still(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
