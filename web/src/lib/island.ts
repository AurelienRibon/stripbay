import { spring, springAt } from './spring';

// The motion of the toasts' island: one capsule that changes shape rather than stacking boxes, like a bubble. It
// pops out of a dot for the first toast and swells to the size of its lines, its width swinging well past it and
// back while its height gives way around the text. It swells the same way to each new size as toasts come, go or
// change, and snaps back into the dot after the last one, the dot then popping away. With reduced motion,
// everything happens at once.
//
// Its box takes its new size at once, its lines laid out in it: only transforms draw the shape in between, so the
// compositor draws every frame of it (WebKit draws anything else at most 60 times a second). The island's coats (its
// shadows, ring and fill, see ToastStack) are each the union of four discs at its corners and two bars between them,
// which move and scale to their part of each shape: its round ends stay round. Its view, which clips its lines,
// scales to the shape while its lines scale back, so they hold still at their size.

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
const RADIUS = 20; // the island's corners (ToastStack)
const VANISH_ID = 'vanish';
const RESIZE_ID = 'resize';

export const PIECES = ['tl', 'tr', 'bl', 'br', 'across', 'down'] as const;

export interface Size {
  width: number;
  height: number;
}

export function appear(island: HTMLElement, line: Element): Promise<void> {
  if (still()) return Promise.resolve();
  island.animate([GONE, SHOWN], { duration: 420, easing: POP });
  const timing = { duration: OPEN_MS, delay: 150, fill: 'backwards', id: RESIZE_ID } as const;
  morph(island, bounce({ width: DOT, height: DOT }, sizeOf(island)), timing);
  return finished(line.animate(BLUR_IN, { duration: 300, delay: 280, easing: EASE_OUT, fill: 'backwards' }));
}

// Resolves once the island is a dot again and gone, or as soon as a new toast stops it.
export function vanish(island: HTMLElement, line: Element): Promise<void> {
  if (still()) return Promise.resolve();
  const from = shapeOf(island);
  cancel(island, RESIZE_ID); // the shrink takes over
  line.animate([...BLUR_IN].reverse(), { duration: 160, fill: 'forwards' });
  const options = { fill: 'forwards', id: VANISH_ID } as const;
  const shrink = morph(island, intoDot(from), { ...options, duration: 520 });
  const pop = island.animate([SHOWN, GONE], { ...options, duration: 260, delay: 380, easing: BACK_IN });
  const all = [...shrink, pop];
  return Promise.all(all.map(finished)).then(() => {
    for (const animation of all) animation.cancel();
  });
}

export function stopVanishing(island: Element): void {
  cancel(island, VANISH_ID);
}

// From the size it showed before the last change (see shapeOf) to the one its box has now.
export function resizeFrom(island: HTMLElement, before: Size): void {
  cancel(island, RESIZE_ID);
  if (still()) return;
  const after = sizeOf(island);
  const same = Math.abs(before.width - after.width) < 0.5 && Math.abs(before.height - after.height) < 0.5;
  if (!same) morph(island, bounce(before, after), { duration: RESIZE_MS, id: RESIZE_ID });
}

// The size the island shows now, in the middle of a change too: where the next change starts from.
export function shapeOf(island: HTMLElement): Size {
  const box = sizeOf(island);
  const view = island.querySelector('.view');
  const scale = new DOMMatrixReadOnly(view ? getComputedStyle(view).transform : 'none');
  return { width: box.width * scale.a, height: box.height * scale.d };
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

// What the island shows at a moment: its size, and how far its top is below the top of its box.
interface Shape extends Size {
  top: number;
}

interface Box extends Size {
  x: number;
  y: number;
}

type Piece = (typeof PIECES)[number];

// A change of size as a bubble, sampled from a spring: the width swings OVERSHOOT past its new size and back, the
// height gives way as the width stretches past it and swells back as it falls short, never more than the width
// swings. On the way there, the island grows down from its top; once there, it swings evenly around its text, what
// its height lacks of its new size shared by both edges.
function bounce(from: Size, to: Size): Shape[] {
  const dx = to.width - from.width;
  const dy = to.height - from.height;
  const squash = Math.min(SQUASH_PX, OVERSHOOT * Math.abs(dx)) * Math.sign(dx);
  const shapes: Shape[] = [];
  let swung = false; // once the width reaches its new size
  for (let i = 0; i <= FRAMES; i++) {
    const s = i === FRAMES ? 1 : springAt(OVERSHOOT, i / FRAMES);
    swung ||= s >= 1;
    const squashed = swung ? (squash * (s - 1)) / OVERSHOOT : 0; // all of squash at the first swing
    const height = from.height + dy * s - squashed;
    shapes.push({ width: from.width + dx * s, height, top: swung ? (to.height - height) / 2 : 0 });
  }
  return shapes;
}

// The shrink into the dot, up to the top of the box, on a spring that swings STRETCH_PX past the larger of the two
// moves, whatever their length.
function intoDot(from: Size): Shape[] {
  const overshoot = STRETCH_PX / Math.max(Math.abs(from.width - DOT), Math.abs(from.height - DOT));
  return Array.from({ length: FRAMES + 1 }, (_, i) => {
    const s = i === FRAMES ? 1 : springAt(overshoot, i / FRAMES);
    return { width: from.width + (DOT - from.width) * s, height: from.height + (DOT - from.height) * s, top: 0 };
  });
}

// Takes the island through these shapes, sampled evenly over the animation. Returns its animations.
function morph(island: HTMLElement, shapes: Shape[], timing: KeyframeAnimationOptions): Animation[] {
  const box = sizeOf(island);
  const coats = [...island.querySelectorAll('.coat')].flatMap((coat) => {
    const outset = parseFloat(getComputedStyle(coat).getPropertyValue('--outset'));
    const rest = pieces({ ...box, top: 0 }, box, outset);
    const frames = shapes.map((shape) => pieces(shape, box, outset));
    return PIECES.flatMap((piece) => {
      const keyframes = frames.map((frame) => ({ transform: move(laidOut(rest[piece]), frame[piece]) }));
      return [...coat.querySelectorAll(`.${piece}`)].map((element) => element.animate(keyframes, timing));
    });
  });
  return [...coats, ...clip(island, shapes, box, timing)];
}

// The view scales to each shape from the top middle of the box, and the lines in it scale back.
function clip(island: HTMLElement, shapes: Shape[], box: Size, timing: KeyframeAnimationOptions): Animation[] {
  const scales = shapes.map(({ width, height, top }) => ({ x: width / box.width, y: height / box.height, top }));
  const view = scales.map(({ x, y, top }) => ({ transform: `translateY(${top}px) scale(${x}, ${y})` }));
  const lines = scales.map(({ x, y, top }) => ({ transform: `scale(${1 / x}, ${1 / y}) translateY(${-top}px)` }));
  return [
    ...[...island.querySelectorAll('.view')].map((element) => element.animate(view, timing)),
    ...[...island.querySelectorAll('.lines')].map((element) => element.animate(lines, timing)),
  ];
}

// Where the pieces of a coat lie for that shape of the island, in the coat's box, which reaches `outset` past the
// island's box all around, as the coat reaches past the island's edge: like a box-shadow's spread, its corners round
// by as much more. A disc at each corner, a bar across between the upper and lower ones, a bar down between the left
// and right ones.
function pieces(shape: Shape, box: Size, outset: number): Record<Piece, Box> {
  const width = shape.width + 2 * outset;
  const height = shape.height + 2 * outset;
  const round = Math.max(0, Math.min(RADIUS, shape.width / 2, shape.height / 2) + outset);
  const left = (box.width - shape.width) / 2;
  const right = left + width - 2 * round;
  const top = shape.top;
  const bottom = top + height - 2 * round;
  const disc = (x: number, y: number): Box => ({ x, y, width: 2 * round, height: 2 * round });
  return {
    tl: disc(left, top),
    tr: disc(right, top),
    bl: disc(left, bottom),
    br: disc(right, bottom),
    across: { x: left, y: top + round, width, height: height - 2 * round },
    down: { x: left + round, y: top, width: width - 2 * round, height },
  };
}

// A piece as CSS lays it out, a bar being at least a pixel thick even when the island has no room for it.
function laidOut(piece: Box): Box {
  return { ...piece, width: Math.max(piece.width, 1), height: Math.max(piece.height, 1) };
}

// The transform that takes a piece from where it is laid out to where it lies, from its top left corner.
function move(from: Box, to: Box): string {
  return `translate(${to.x - from.x}px, ${to.y - from.y}px) scale(${to.width / from.width}, ${to.height / from.height})`;
}

// The size of the island's box, its transforms aside.
function sizeOf(island: HTMLElement): Size {
  const style = getComputedStyle(island);
  return { width: parseFloat(style.width), height: parseFloat(style.height) };
}

function cancel(island: Element, id: string): void {
  for (const animation of island.getAnimations({ subtree: true })) if (animation.id === id) animation.cancel();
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
