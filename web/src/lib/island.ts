import { spring, springAt } from './spring';

// The motion of the toasts' island: one capsule that changes shape rather than stacking boxes, like a bubble. It
// pops out of a dot for the first toast and swells to the size of its lines, its width swinging well past it and
// back while its height gives way around the text. It swells the same way to each new size as toasts come, go or
// change, and snaps back into the dot after the last one, the dot then popping away. With reduced motion,
// everything happens at once.

const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const BACK_IN = 'cubic-bezier(0.5, -0.5, 0.75, 0)'; // swells a little before it goes
const POP = spring(0.25); // the dot swings a quarter past its size
const OPEN_MS = 1200;
const RESIZE_MS = 940;
const OVERSHOOT = 0.24; // how far the bubble swings past each new size, as a part of the way there
const SQUASH_PX = 6; // what its height gives as its width stretches past its size
const FRAMES = 64;
const STRETCH_PX = 10; // how far the capsule swings past the dot as it shrinks into it
const DOT = 36;
const GIVE = '--give'; // what the height lacks of its new size, see bounce
const VANISH_ID = 'vanish';
const RESIZE_ID = 'resize';
const LINES_WIDTH = '--lines-width'; // the width the lines keep, see holdLines

export function appear(island: HTMLElement, line: Element): Promise<void> {
  if (still()) return Promise.resolve();
  const settled = holdLines(island);
  island.animate([GONE, SHOWN], { duration: 420, easing: POP });
  const grow = island.animate(bounce({ width: DOT, height: DOT }, settled), {
    duration: OPEN_MS,
    delay: 150,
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
  const resize = island.animate(bounce(before, after), { duration: RESIZE_MS, id: RESIZE_ID });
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

const SHOWN = { scale: '1', opacity: 1 };
const GONE = { scale: '0', opacity: 0 };

const BLUR_IN = [
  { opacity: 0, filter: 'blur(4px)' },
  { opacity: 1, filter: 'blur(0)' },
];

interface Size {
  width: number;
  height: number;
}

// A change of size as a bubble, sampled from a spring: the width swings OVERSHOOT past its new size and back, the
// height gives way as the width stretches past it and swells back as it falls short, never more than the width
// swings. Once there, the island swings evenly around its text: what its height lacks of its new size (--give) is
// shared by both edges (see ToastStack).
function bounce(from: Size, to: Size): Keyframe[] {
  const dx = to.width - from.width;
  const dy = to.height - from.height;
  const squash = Math.min(SQUASH_PX, OVERSHOOT * Math.abs(dx)) * Math.sign(dx);
  const frames: Keyframe[] = [];
  let swung = false; // once the width reaches its new size: on the way there, the island grows down from its top
  for (let i = 0; i <= FRAMES; i++) {
    const t = i / FRAMES;
    const s = i === FRAMES ? 1 : springAt(OVERSHOOT, t);
    swung ||= s >= 1;
    const squashed = swung ? (squash * (s - 1)) / OVERSHOOT : 0; // all of squash at the first swing
    const height = from.height + dy * s - squashed;
    const give = swung ? to.height - height : 0;
    frames.push({ offset: t, width: `${from.width + dx * s}px`, height: `${height}px`, [GIVE]: `${give}px` });
  }
  return frames;
}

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

// The spring of the shrink into the dot: it swings STRETCH_PX past the larger of the two moves, whatever their length.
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
