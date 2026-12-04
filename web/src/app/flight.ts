import type { Spot } from './placement';
import type { Flight, Slot } from './scene';

// A row in flight is drawn above the list and placed every frame between the place it left and the one it
// lands in, both measured again each time: sections growing or shrinking meanwhile never leave it behind.
// Into a folded header or a Show more button, it shrinks into that pill near the end of its trip.

interface Box {
  x: number; // left, from the left of the list
  w: number;
  h: number;
  cy: number; // vertical center, from the top of the list
  pill: boolean; // a folded header or a Show more button rather than a row
}

const ROW_HEIGHT = 40;

export function placeFlyer(root: HTMLElement, flight: Flight, progress: number): void {
  const flyer = root.querySelector<HTMLElement>(`[data-flyer="${flight.id}"]`);
  const list = root.getBoundingClientRect();
  const from = anchorBox(root, list, flight.from, flight.origin);
  const to = anchorBox(root, list, flight.to, flight.pad);
  const start = from ?? to;
  const end = to ?? from;
  if (!flyer || !start || !end) return;

  const p = easeInOut(progress);
  let x = lerp(start.x, end.x, p);
  let w = lerp(start.w, end.w, p);
  let h = ROW_HEIGHT;
  let morph = 0; // 1: the row has become the header it goes into
  let scale = 1;
  if (start.pill || end.pill) {
    morph = end.pill ? smooth((p - 0.45) / 0.55) : 1 - smooth(p / 0.55);
    const [row, pill] = end.pill ? [start, end] : [end, start];
    x = lerp(row.x, pill.x, morph);
    w = lerp(row.w, pill.w, morph);
    h = lerp(ROW_HEIGHT, pill.h, morph);
  } else {
    const arc = Math.sin(Math.PI * p); // a slight curve and lift halfway
    x += arc * 8;
    scale = 1 + arc * 0.012;
  }
  const y = lerp(start.cy, end.cy, p) - h / 2;

  flyer.style.width = `${w}px`;
  flyer.style.height = `${h}px`;
  flyer.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  flyer.style.setProperty('--row-width', `${(start.pill ? end : start).w}px`);
  flyer.style.setProperty('--row-opacity', String(1 - smooth((morph - 0.55) / 0.45)));
  flyer.classList.toggle('sinking', morph > 0.55);
}

// The row leading in the direction of travel leaves first: a train of rows never piles up.
export function leadOrder(root: HTMLElement, flights: Flight[]): Flight[] {
  const list = root.getBoundingClientRect();
  const lead = (flight: Flight): number => {
    const from = anchorBox(root, list, flight.from, flight.origin);
    const to = anchorBox(root, list, flight.to, flight.pad);
    if (!from || !to) return 0;
    return to.cy >= from.cy ? -from.cy : from.cy;
  };
  return flights.toSorted((a, b) => lead(a) - lead(b));
}

// Where a ticket sits on screen: its slot, the header of its folded group or the Show more button below its
// rows. Sections and rows on their way out are left aside.
function anchorBox(root: HTMLElement, list: DOMRect, spot: Spot, slot: Slot | null): Box | null {
  const group = root.querySelector(`[data-group="${spot.group}"]:not([data-leaving])`);
  const element =
    spot.at === 'row'
      ? slot && group?.querySelector(`[data-slot="${slot.key}"]:not([data-leaving])`)
      : group?.querySelector(spot.at === 'head' ? '[data-head]' : '[data-more]');
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  const cy = rect.top - list.top + rect.height / 2;
  if (spot.at === 'row') return { x: rect.left - list.left, w: rect.width, h: rect.height, cy, pill: false };
  return { x: rect.left - list.left - 6, w: rect.width + 16, h: 30, cy, pill: true };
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
