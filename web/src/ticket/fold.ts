// Transition hook for a block that leaves the top of the page: it fades, then closes its gap (margin included),
// so what is below glides up rather than jumps. Out of sight or with reduced motion, it goes at once.

const FADE_MS = 180;
const FOLD_MS = 340;
const FOLD_EASE = 'cubic-bezier(0.45, 0, 0.2, 1)';

export function foldAway(el: Element, done: () => void): void {
  if (!(el instanceof HTMLElement) || still() || !inSight(el.getBoundingClientRect())) return done();
  const open = openBox(el);
  const faded = { opacity: 0, transform: 'scale(0.985)' };
  el.style.overflow = 'hidden'; // the content would spill out of the closing box
  const animation = el.animate(
    [
      { ...open, opacity: 1, transform: 'none', easing: 'ease-out' },
      { ...open, ...faded, offset: FADE_MS / (FADE_MS + FOLD_MS), easing: FOLD_EASE },
      { ...closedBox(), ...faded },
    ],
    { duration: FADE_MS + FOLD_MS },
  );
  void animation.finished.catch(() => undefined).then(done);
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

function closedBox(): Keyframe {
  return {
    height: '0px',
    paddingTop: '0px',
    paddingBottom: '0px',
    borderTopWidth: '0px',
    borderBottomWidth: '0px',
    marginBottom: '0px',
  };
}

function inSight(box: DOMRect): boolean {
  return box.bottom > 0 && box.top < window.innerHeight;
}

function still(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
