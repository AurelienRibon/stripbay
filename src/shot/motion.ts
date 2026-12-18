import type { Rgba } from './png';

// Finds the pops of a film: a part of the picture that changes at once, in one to three frames, while it stays calm
// the frames before and after. What a viewer misses in a GIF that plays, and sees as a jump.
//
// Adapted from measureMotion in cinetic (MIT, https://github.com/Leonxlnx/cinetic, kit/scripts/frames.mjs): each
// frame reduced to 160 pixels wide in grayscale, and its change from the frame before averaged on a grid of 8x8 cells.
// Measured at 60 fps, a frame per refresh of a screen: slower, the first frame of a fast transition (140 ms in
// ease-out) holds most of its motion, and passes for a pop.

export const MOTION_FPS = 60;

// A frame reduced to what the measure needs.
export interface Sample {
  width: number;
  height: number;
  gray: Uint8Array; // 0 to 255, row after row
}

// A pop, in frames of the measure: the first one shows the change from the frame before.
export interface Burst {
  first: number;
  last: number;
  box: Box;
  share: number; // of the area, 0 to 1
}

// In fractions of the area, 0 to 1.
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const SAMPLE_WIDTH = 160;
const MIN_SAMPLE_HEIGHT = 16;
const GRID = 8; // cells per side
const CALM = 3; // steps before and after a pop where its cells barely change
const MAX_STEPS = 3; // a pop changes in that many steps at most: in one, or in and out again
const MIN_CELLS = 2; // a lone cell is a caret, a few pixels of text

// The frame reduced to SAMPLE_WIDTH pixels wide, each pixel the mean luma of the block of the frame it covers.
export function sampleOf(image: Rgba): Sample {
  const width = SAMPLE_WIDTH;
  const height = Math.max(MIN_SAMPLE_HEIGHT, Math.round((width * image.height) / image.width));
  const gray = new Uint8Array(width * height);
  const columns = spans(image.width, width);
  const rows = spans(image.height, height);
  rows.forEach(([top, bottom], y) => {
    columns.forEach(([left, right], x) => {
      let sum = 0;
      for (let row = top; row < bottom; row++) {
        for (let at = (row * image.width + left) * 4, end = at + (right - left) * 4; at < end; at += 4) {
          sum += 0.299 * (image.data[at] ?? 0) + 0.587 * (image.data[at + 1] ?? 0) + 0.114 * (image.data[at + 2] ?? 0);
        }
      }
      gray[y * width + x] = Math.round(sum / ((bottom - top) * (right - left)));
    });
  });
  return { width, height, gray };
}

// The pops of samples taken at MOTION_FPS, in order, null when there are too few samples to tell. Groups of cells
// that pop together or a frame or two apart, and touch, are one pop.
export function findPops(samples: Sample[]): Burst[] | null {
  if (samples.length < 2 * CALM + 2) return null;
  const steps = samples.slice(1).map((sample, index) => cellChanges(sampleAt(samples, index), sample));
  const threshold = movingCell(steps);
  const pops: Pop[] = [];
  for (let start = CALM; start + CALM < steps.length; start++) {
    for (let count = 1; count <= MAX_STEPS && start + count - 1 + CALM < steps.length; count++) {
      const end = start + count - 1;
      const cells = poppingCells(steps, start, end, threshold);
      for (const group of touchingGroups(cells)) {
        if (group.length >= MIN_CELLS) addPop(pops, group, start + 1, end + 1);
      }
    }
  }
  return pops.map(({ first, last, cells }) => ({ first, last, box: boxOf(cells), share: cells.size / GRID ** 2 }));
}

// A pop as it is gathered: its cells, indexes of the grid row after row.
interface Pop {
  first: number;
  last: number;
  cells: Set<number>;
}

// A cell pops from step start to end when it changes much more there than in the steps around, the first and last
// of them strongly. Over three steps, the one in the middle is calm: something shows for two frames, then goes.
function poppingCells(steps: Float64Array[], start: number, end: number, threshold: number): boolean[] {
  return Array.from({ length: GRID ** 2 }, (_, cell) => {
    const value = (step: number) => steps[step]?.[cell] ?? 0;
    const peakOf = (from: number, to: number) => Math.max(...range(from, to).map(value));
    const peak = peakOf(start, end);
    const before = peakOf(start - CALM, start - 1);
    const after = peakOf(end + 1, end + CALM);
    const floor = Math.max(3, threshold * 5, before * 5, after * 5);
    const sharp = value(start) > peak * 0.35 && value(end) > peak * 0.35;
    const calmMiddle = end - start < 2 || value(start + 1) < peak * 0.25;
    return peak > floor && sharp && calmMiddle;
  });
}

// Merges the group into a pop that started at most two frames before and touches it, else adds a pop.
function addPop(pops: Pop[], group: number[], first: number, last: number): void {
  const box = boxOf(group);
  const prior = pops.find((pop) => first >= pop.first && first <= pop.first + 2 && touch(box, boxOf(pop.cells)));
  if (!prior) {
    pops.push({ first, last, cells: new Set(group) });
    return;
  }
  prior.last = Math.max(prior.last, last);
  for (const cell of group) prior.cells.add(cell);
}

// The mean change of each cell of the grid from one sample to the next, 0 to 255.
function cellChanges(from: Sample, to: Sample): Float64Array {
  const sums = new Float64Array(GRID ** 2);
  const sizes = new Float64Array(GRID ** 2);
  for (let y = 0; y < to.height; y++) {
    const row = Math.floor((y * GRID) / to.height) * GRID;
    for (let x = 0; x < to.width; x++) {
      const cell = row + Math.floor((x * GRID) / to.width);
      const at = y * to.width + x;
      sums[cell] = (sums[cell] ?? 0) + Math.abs((to.gray[at] ?? 0) - (from.gray[at] ?? 0));
      sizes[cell] = (sizes[cell] ?? 0) + 1;
    }
  }
  return sums.map((sum, cell) => sum / (sizes[cell] ?? 1));
}

// The change above which a cell moves: a little over the noise of the film, the change most cells stay under.
function movingCell(steps: Float64Array[]): number {
  const noise = quantile(
    steps.flatMap((step) => Array.from(step)),
    0.2,
  );
  return Math.min(3, Math.max(0.35, noise * 4 + 0.2));
}

// Groups of cells that touch by a side.
function touchingGroups(cells: boolean[]): number[][] {
  const seen = new Set<number>();
  const groups: number[][] = [];
  cells.forEach((on, start) => {
    if (!on || seen.has(start)) return;
    const group: number[] = [];
    const todo = [start];
    seen.add(start);
    for (let cell = todo.pop(); cell !== undefined; cell = todo.pop()) {
      group.push(cell);
      for (const next of neighbours(cell)) {
        if (cells[next] && !seen.has(next)) {
          seen.add(next);
          todo.push(next);
        }
      }
    }
    groups.push(group);
  });
  return groups;
}

function neighbours(cell: number): number[] {
  const x = cell % GRID;
  const y = Math.floor(cell / GRID);
  const sides = [
    [x - 1, y],
    [x + 1, y],
    [x, y - 1],
    [x, y + 1],
  ];
  return sides
    .filter(([a = -1, b = -1]) => a >= 0 && a < GRID && b >= 0 && b < GRID)
    .map(([a = 0, b = 0]) => b * GRID + a);
}

function boxOf(cells: Iterable<number>): Box {
  const list = [...cells];
  const xs = list.map((cell) => cell % GRID);
  const ys = list.map((cell) => Math.floor(cell / GRID));
  return {
    left: Math.min(...xs) / GRID,
    top: Math.min(...ys) / GRID,
    right: (Math.max(...xs) + 1) / GRID,
    bottom: (Math.max(...ys) + 1) / GRID,
  };
}

// Boxes that overlap or share an edge.
function touch(a: Box, b: Box): boolean {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

// [start, end) of the source pixels each of count samples covers, at least one.
function spans(size: number, count: number): [number, number][] {
  return Array.from({ length: count }, (_, index) => {
    const start = Math.min(size - 1, Math.floor((index * size) / count));
    return [start, Math.max(start + 1, Math.floor(((index + 1) * size) / count))];
  });
}

function quantile(values: number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  const at = (sorted.length - 1) * fraction;
  const below = sorted[Math.floor(at)] ?? 0;
  const above = sorted[Math.ceil(at)] ?? below;
  return below + (above - below) * (at - Math.floor(at));
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

function sampleAt(samples: Sample[], index: number): Sample {
  const sample = samples[index];
  if (!sample) throw new Error(`Missing sample ${index}`);
  return sample;
}
