// The motion of the toasts' island: one capsule that changes shape rather than stacking boxes. It grows out of a
// dot for the first toast, follows the size of its lines as toasts come and go, and shrinks back into the dot
// after the last one. With reduced motion, everything happens at once.

const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const SPRING = 'cubic-bezier(0.34, 1.32, 0.64, 1)'; // a slight overshoot, as a capsule settling
const DOT = '36px';
const VANISH_ID = 'vanish';
const RESIZE_ID = 'resize';

export function appear(island: Element, line: Element): Promise<void> {
  if (still()) return Promise.resolve();
  const { width, height } = island.getBoundingClientRect();
  island.animate(
    [
      { width: DOT, height: DOT, opacity: 0, transform: 'scale(0.5)', easing: EASE_OUT },
      { width: DOT, height: DOT, opacity: 1, transform: 'none', offset: 0.24, easing: SPRING },
      { width: `${width}px`, height: `${height}px`, opacity: 1, transform: 'none' },
    ],
    { duration: 680 },
  );
  return finished(line.animate(BLUR_IN, { duration: 300, delay: 240, easing: EASE_OUT, fill: 'backwards' }));
}

// Resolves once the island is a dot again and gone, or as soon as a new toast stops it.
export function vanish(island: Element, line: Element): Promise<void> {
  if (still()) return Promise.resolve();
  const { width, height } = island.getBoundingClientRect();
  line.animate([...BLUR_IN].reverse(), { duration: 160, fill: 'forwards' });
  const animation = island.animate(
    [
      {
        width: `${width}px`,
        height: `${height}px`,
        opacity: 1,
        transform: 'none',
        easing: 'cubic-bezier(0.5, 0, 0.2, 1)',
      },
      { width: DOT, height: DOT, opacity: 1, transform: 'none', offset: 0.62, easing: 'cubic-bezier(0.5, 0, 0.75, 0)' },
      { width: DOT, height: DOT, opacity: 0, transform: 'scale(0.4)' },
    ],
    { duration: 560, fill: 'forwards', id: VANISH_ID },
  );
  return finished(animation).then(() => animation.cancel());
}

export function stopVanishing(island: Element): void {
  for (const animation of island.getAnimations()) if (animation.id === VANISH_ID) animation.cancel();
}

// From the size it had before the last change to the one it has now, its content laid out at once.
export function resizeFrom(island: Element, before: DOMRect): void {
  for (const animation of island.getAnimations()) if (animation.id === RESIZE_ID) animation.cancel();
  const after = island.getBoundingClientRect();
  const same = Math.abs(before.width - after.width) < 0.5 && Math.abs(before.height - after.height) < 0.5;
  if (same || still()) return;
  const from = { width: `${before.width}px`, height: `${before.height}px` };
  const to = { width: `${after.width}px`, height: `${after.height}px` };
  island.animate([from, to], { duration: 460, easing: SPRING, id: RESIZE_ID });
}

export function lineIn(line: Element): Promise<void> {
  if (still()) return Promise.resolve();
  const keyframes = [
    { opacity: 0, transform: 'translateY(-6px)' },
    { opacity: 1, transform: 'none' },
  ];
  return finished(line.animate(keyframes, { duration: 280, delay: 120, easing: EASE_OUT, fill: 'backwards' }));
}

export function lineOut(line: Element): Promise<void> {
  if (still()) return Promise.resolve();
  return finished(line.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' }));
}

// An error says so with a short shake, once the island has its shape.
export function shake(island: Element, delay: number): void {
  if (still()) return;
  const keyframes = ['0', '-5px', '4px', '-3px', '2px', '0'].map((x) => ({ translate: x }));
  island.animate(keyframes, { duration: 380, delay, easing: 'ease-out' });
}

const BLUR_IN = [
  { opacity: 0, filter: 'blur(4px)' },
  { opacity: 1, filter: 'blur(0)' },
];

function still(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Settles on cancel too: a toast cut short still leaves.
function finished(animation: Animation): Promise<void> {
  return animation.finished.then(
    () => undefined,
    () => undefined,
  );
}
