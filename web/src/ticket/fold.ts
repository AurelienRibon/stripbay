import { pageTransitionPlaying } from '../composables/pageTransition';

// Transition hooks for a block that leaves or comes back near the top of the page. Leaving, it fades then closes
// its room (margin and the parent's gap included), so what is below glides up rather than jumps; coming back, it
// opens its room then fades in. Out of sight, with reduced motion or while the page itself comes in or goes, it goes
// or comes at once: played through a page transition, its motion shows torn, as a blink.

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

export function unfold(el: Element, done: () => void): void {
  if (!(el instanceof HTMLElement) || !animated(el)) return done();
  const open = openBox(el);
  el.style.overflow = 'clip';
  run(el, () => {
    el.style.overflow = '';
    done();
  }, [
    { ...closedBox(el), ...FADED, easing: FOLD_EASE },
    { ...open, ...FADED, offset: 1 - FADE_AT, easing: 'ease-out' },
    { ...open, ...SHOWN },
  ]);
}

// A line whose height changed at once as the block under it unfolds or folds (a title that wraps once its row is
// open): from the height it had, it goes to its own in step with the room of that block, so what is under the line
// glides with the rest.
export function glide(el: Element, from: number, folding: boolean): void {
  if (!(el instanceof HTMLElement)) return;
  el.getAnimations().forEach((animation) => animation.cancel());
  const to = el.getBoundingClientRect().height;
  if (Math.abs(to - from) < 0.5 || !animated(el)) return;
  el.style.overflow = 'clip';
  const animation = el.animate([{ height: `${from}px` }, { height: `${to}px` }], {
    duration: FOLD_MS,
    delay: folding ? FADE_MS : 0,
    easing: FOLD_EASE,
    fill: 'backwards',
  });
  void animation.finished
    .catch(() => undefined)
    .then(() => {
      if (!el.getAnimations().length) el.style.overflow = '';
    });
}

function run(el: HTMLElement, done: () => void, keyframes: Keyframe[]): void {
  const animation = el.animate(keyframes, { duration: FADE_MS + FOLD_MS });
  void animation.finished.catch(() => undefined).then(done);
}

function animated(el: HTMLElement): boolean {
  return !still() && !pageTransitionPlaying() && inSight(el.getBoundingClientRect());
}

// Everything that takes vertical room, as it is now: `height` covers padding and border (border-box).
function openBox(el: HTMLElement): Keyframe {
  const style = getComputedStyle(el);
  return {
    height: `${el.offsetHeight}px`,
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
