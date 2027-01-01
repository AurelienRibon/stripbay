import { Vector3 } from 'three';

// Values over time, in seconds. Everything of the opening is a function of the time alone: the lens (lens.ts) looks at
// the scene at several times for one picture.

export type Curve = (t: number) => number;
export type Path = (t: number) => Vector3;
type Key = readonly [at: number, value: number];
type PathKey = readonly [at: number, x: number, y: number, z: number];

// Through all the keys, with no overshoot between two of them (monotone cubic), and still at both ends.
export function curve(...keys: Key[]): Curve {
  const slopes = keys.map((_, index) => slopeAt(keys, index));
  return (t) => {
    const after = keys.findIndex(([at]) => at > t);
    if (after === 0) return keys[0]?.[1] ?? 0;
    const from = keys[after - 1];
    const to = keys[after];
    if (!from || !to) return keys.at(-1)?.[1] ?? 0;
    const span = to[0] - from[0];
    const u = (t - from[0]) / span;
    const inSlope = (slopes[after - 1] ?? 0) * span;
    const outSlope = (slopes[after] ?? 0) * span;
    const u2 = u * u;
    const u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * from[1] + (u3 - 2 * u2 + u) * inSlope + (3 * u2 - 2 * u3) * to[1] + (u3 - u2) * outSlope
    );
  };
}

export function path(...keys: PathKey[]): Path {
  const [x, y, z] = ([1, 2, 3] as const).map((axis) => curve(...keys.map((key) => [key[0], key[axis]] as const)));
  return (t) => new Vector3(x?.(t), y?.(t), z?.(t));
}

// The area under a speed: how far something went.
export function travelled(speed: Curve, until: number): Curve {
  const STEP = 1 / 240;
  const sums = [0];
  for (let t = 0; t < until; t += STEP) sums.push((sums.at(-1) ?? 0) + speed(t + STEP / 2) * STEP);
  return (t) => {
    const at = Math.min(Math.max(t / STEP, 0), sums.length - 1.001);
    const before = sums[Math.floor(at)] ?? 0;
    return before + ((sums[Math.floor(at) + 1] ?? before) - before) * (at % 1);
  };
}

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
export const mix = (from: number, to: number, t: number) => from + (to - from) * t;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const easeIn = (t: number) => t ** 3;
export const easeOutBack = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
// How far through `from` to `from + lasts`, from 0 to 1.
export const progress = (t: number, from: number, lasts: number) => clamp01((t - from) / lasts);

// The same numbers on each shoot.
export function randomOf(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

function slopeAt(keys: Key[], index: number): number {
  const before = keys[index - 1];
  const here = keys[index];
  const after = keys[index + 1];
  if (!before || !here || !after) return 0;
  const left = (here[1] - before[1]) / (here[0] - before[0]);
  const right = (after[1] - here[1]) / (after[0] - here[0]);
  if (left * right <= 0) return 0;
  return (2 * left * right) / (left + right);
}
