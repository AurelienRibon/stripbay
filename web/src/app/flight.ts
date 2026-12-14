import type { Spot } from './placement';
import type { Flight, Slot } from './scene';

// A row in flight is drawn above the list and travels from the place it left to the one it lands in. Its path is
// sampled into the keyframes of a transform, which the browser plays off the main thread, at the rate of the
// screen. Both places are measured again every frame: a section growing or shrinking meanwhile moves one, and the
// trip is planned again from there, so it never lands beside its place. Into a folded header or a Show more button,
// it shrinks into that pill near the end of its trip: the element marked data-pill there, else the whole of it.

interface Box {
  x: number; // left, from the left of the list
  w: number;
  h: number;
  cy: number; // vertical center, from the top of the list
  pill: boolean; // a folded header or a Show more button rather than a row
}

// A trip under way: from and to as measured when it was planned, and the animations playing it.
export interface Trip {
  from: Box;
  to: Box;
  animations: Animation[];
}

interface Pose {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  rowOpacity: number;
  sinking: boolean; // gone into the folded header: no more shadow
}

const SAMPLES = 32; // keyframes along the path: between two of them, a straight line

// Before it lifts off, the flyer covers the place it leaves, wherever the list pushes it.
export function holdFlyer(root: HTMLElement, flight: Flight<string>): void {
  const flyer = flyerOf(root, flight);
  const ends = measure(root, flight);
  if (!flyer || !ends) return;
  const pose = poseAt(ends.from, ends.to, 0);
  setRowWidth(flyer, ends.from, ends.to);
  flyer.style.width = `${pose.w}px`;
  flyer.style.height = `${pose.h}px`;
  flyer.style.transform = transformOf(pose);
}

// Once a frame from its lift-off at `start` (the clock of requestAnimationFrame and of the page's animations):
// starts the trip, plans it again when one of its places moved, and sinks it into a folded header on its way.
export function steer(
  root: HTMLElement,
  flight: Flight<string>,
  trip: Trip | undefined,
  start: number,
  duration: number,
  now: number,
): Trip | undefined {
  const flyer = flyerOf(root, flight);
  const ends = measure(root, flight);
  if (!flyer || !ends) return trip;
  const progress = Math.min(1, (now - start) / duration);
  flyer.classList.toggle('sinking', poseAt(ends.from, ends.to, progress).sinking);
  if (trip && same(trip.from, ends.from) && same(trip.to, ends.to)) return trip;
  for (const animation of trip?.animations ?? []) animation.cancel();
  return { ...ends, animations: play(flyer, ends.from, ends.to, start, duration) };
}

// The row leading in the direction of travel leaves first: a train of rows never piles up.
export function leadOrder<F extends Flight<string>>(root: HTMLElement, flights: F[]): F[] {
  const list = root.getBoundingClientRect();
  const lead = (flight: F): number => {
    const from = anchorBox(root, list, flight.from, flight.origin);
    const to = anchorBox(root, list, flight.to, flight.pad);
    if (!from || !to) return 0;
    return to.cy >= from.cy ? -from.cy : from.cy;
  };
  return flights.toSorted((a, b) => lead(a) - lead(b));
}

// The whole trip as keyframes, timed from `start`. Only a trip into or out of a folded header changes the opacity
// of its row; the size of the flyer changes on that trip too, and between rows of two heights (a row waiting on
// someone else is taller): the size is the one part the main thread plays.
function play(flyer: HTMLElement, from: Box, to: Box, start: number, duration: number): Animation[] {
  const poses = Array.from({ length: SAMPLES + 1 }, (_, index) => poseAt(from, to, index / SAMPLES));
  const timing: KeyframeAnimationOptions = { duration, fill: 'forwards' };
  setRowWidth(flyer, from, to);
  const animations = [
    flyer.animate(
      poses.map((pose) => ({ transform: transformOf(pose) })),
      timing,
    ),
  ];
  if (from.pill || to.pill || from.h !== to.h) {
    animations.push(
      flyer.animate(
        poses.map((pose) => ({ width: `${pose.w}px`, height: `${pose.h}px` })),
        timing,
      ),
    );
  }
  if (from.pill || to.pill) {
    const row = flyer.firstElementChild;
    if (row)
      animations.push(
        row.animate(
          poses.map((pose) => ({ opacity: pose.rowOpacity })),
          timing,
        ),
      );
  }
  for (const animation of animations) animation.startTime = start;
  return animations;
}

// Where the flyer is at `progress` (0 to 1, in time) of its trip.
function poseAt(start: Box, end: Box, progress: number): Pose {
  const p = easeInOut(progress);
  let x = lerp(start.x, end.x, p);
  let w = lerp(start.w, end.w, p);
  let h = lerp(start.h, end.h, p);
  let morph = 0; // 1: the row has become the header it goes into
  let scale = 1;
  if (start.pill || end.pill) {
    morph = end.pill ? smooth((p - 0.45) / 0.55) : 1 - smooth(p / 0.55);
    const [row, pill] = end.pill ? [start, end] : [end, start];
    x = lerp(row.x, pill.x, morph);
    w = lerp(row.w, pill.w, morph);
    h = lerp(row.h, pill.h, morph);
  } else {
    const arc = Math.sin(Math.PI * p); // a slight curve and lift halfway
    x += arc * 8;
    scale = 1 + arc * 0.012;
  }
  const y = lerp(start.cy, end.cy, p) - h / 2;
  return { x, y, w, h, scale, rowOpacity: 1 - smooth((morph - 0.55) / 0.45), sinking: morph > 0.55 };
}

function measure(root: HTMLElement, flight: Flight<string>): { from: Box; to: Box } | null {
  const list = root.getBoundingClientRect();
  const from = anchorBox(root, list, flight.from, flight.origin);
  const to = anchorBox(root, list, flight.to, flight.pad);
  const start = from ?? to;
  const end = to ?? from;
  return start && end ? { from: start, to: end } : null;
}

// Where a ticket sits on screen: its slot, the header of its folded group or the Show more button below its
// rows. Sections and rows on their way out are left aside.
function anchorBox(root: HTMLElement, list: DOMRect, spot: Spot<string>, slot: Slot | null): Box | null {
  const group = root.querySelector(`[data-group="${spot.group}"]:not([data-leaving])`);
  const element =
    spot.at === 'row'
      ? slot && group?.querySelector(`[data-slot="${slot.key}"]:not([data-leaving])`)
      : group?.querySelector(spot.at === 'head' ? '[data-head]' : '[data-more]');
  if (!element) return null;
  const pill = spot.at !== 'row';
  const rect = ((pill && element.querySelector('[data-pill]')) || element).getBoundingClientRect();
  return { x: rect.left - list.left, w: rect.width, h: rect.height, cy: rect.top - list.top + rect.height / 2, pill };
}

function flyerOf(root: HTMLElement, flight: Flight<string>): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-flyer="${flight.id}"]`);
}

// The row inside keeps the width of the list's rows while the flyer around it shrinks into a header.
function setRowWidth(flyer: HTMLElement, from: Box, to: Box): void {
  flyer.style.setProperty('--row-width', `${(from.pill ? to : from).w}px`);
}

function transformOf(pose: Pose): string {
  return `translate(${pose.x}px, ${pose.y}px) scale(${pose.scale})`;
}

function same(a: Box, b: Box): boolean {
  const close = (u: number, v: number): boolean => Math.abs(u - v) < 0.5;
  return a.pill === b.pill && close(a.x, b.x) && close(a.w, b.w) && close(a.h, b.h) && close(a.cy, b.cy);
}

function lerp(a: number, b: number, p: number): number {
  return a + (b - a) * p;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function smooth(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
