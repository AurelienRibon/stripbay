import { spring } from './spring';

// The motion of the toasts' island: one capsule that changes shape rather than stacking boxes, on springs that
// carry it a little past each new size and back. It pops out of a dot for the first toast, follows the size of
// its lines as toasts come and go, and snaps back into the dot after the last one, the dot then popping away.
// With reduced motion, everything happens at once.

const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const BACK_IN = 'cubic-bezier(0.5, -0.5, 0.75, 0)'; // swells a little before it goes
const POP = spring(0.25); // the dot swings a quarter past its size
const STRETCH_PX = 10; // how far a capsule swings past its new size
const DOT = 36;
const VANISH_ID = 'vanish';
const RESIZE_ID = 'resize';
const LINES_WIDTH = '--lines-width'; // the width the lines keep, see holdLines

export function appear(island: HTMLElement, line: Element): Promise<void> {
  if (still()) return Promise.resolve();
  const { width, height } = holdLines(island);
  island.animate([GONE, SHOWN], { duration: 420, easing: POP });
  const grow = island.animate([size(DOT, DOT), size(width, height)], {
    duration: 720,
    delay: 150,
    easing: stretch(width - DOT, height - DOT),
    fill: 'backwards',
    id: RESIZE_ID,
  });
  releaseLines(island, grow);
  return finished(line.animate(BLUR_IN, { duration: 300, delay: 280, easing: EASE_OUT, fill: 'backwards' }));
}

// Resolves once the island is a dot again and gone, or as soon as a new toast stops it.
export function vanish(island: HTMLElement, line: Element): Promise<void> {
  if (still()) return Promise.resolve();
  cancel(island, RESIZE_ID); // the shrink takes over
  const { width, height } = island.getBoundingClientRect();
  island.style.setProperty(LINES_WIDTH, `${width}px`);
  line.animate([...BLUR_IN].reverse(), { duration: 160, fill: 'forwards' });
  const options = { fill: 'forwards', id: VANISH_ID } as const;
  const shrink = island.animate([size(width, height), size(DOT, DOT)], {
    ...options,
    duration: 520,
    easing: stretch(width - DOT, height - DOT),
  });
  const pop = island.animate([SHOWN, GONE], { ...options, duration: 260, delay: 380, easing: BACK_IN });
  return Promise.all([finished(shrink), finished(pop)]).then(() => {
    shrink.cancel();
    pop.cancel();
  });
}

export function stopVanishing(island: Element): void {
  cancel(island, VANISH_ID);
}

// From the size it had before the last change to the one it has now, its content laid out at once.
export function resizeFrom(island: HTMLElement, before: DOMRect): void {
  cancel(island, RESIZE_ID);
  if (still()) return;
  const after = holdLines(island);
  const same = Math.abs(before.width - after.width) < 0.5 && Math.abs(before.height - after.height) < 0.5;
  if (same) return freeLines(island);
  const resize = island.animate([size(before.width, before.height), size(after.width, after.height)], {
    duration: 560,
    easing: stretch(after.width - before.width, after.height - before.height),
    id: RESIZE_ID,
  });
  releaseLines(island, resize);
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

const SHOWN = { scale: '1', opacity: 1 };
const GONE = { scale: '0', opacity: 0 };

const BLUR_IN = [
  { opacity: 0, filter: 'blur(4px)' },
  { opacity: 1, filter: 'blur(0)' },
];

// The island's size once settled, its lines held at that width and in place while it swings around them: it
// opens and closes over their text rather than reflow it.
function holdLines(island: HTMLElement): DOMRect {
  freeLines(island);
  const settled = island.getBoundingClientRect();
  island.style.setProperty(LINES_WIDTH, `${settled.width}px`);
  return settled;
}

// Once the island has its size, unless a newer change took over.
function releaseLines(island: HTMLElement, animation: Animation): void {
  animation.finished.then(
    () => freeLines(island),
    () => undefined,
  );
}

function freeLines(island: HTMLElement): void {
  island.style.removeProperty(LINES_WIDTH);
}

// The spring of a change of size: it swings STRETCH_PX past the larger of the two moves, whatever their length.
function stretch(dx: number, dy: number): string {
  return spring(STRETCH_PX / Math.max(Math.abs(dx), Math.abs(dy)));
}

function cancel(island: Element, id: string): void {
  for (const animation of island.getAnimations()) if (animation.id === id) animation.cancel();
}

function size(width: number, height: number): Keyframe {
  return { width: `${width}px`, height: `${height}px` };
}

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
