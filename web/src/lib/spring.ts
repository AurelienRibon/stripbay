// A damped spring as a CSS easing: from rest at 0 to rest at 1, swinging past 1 by `overshoot` (0.1: a tenth
// of the way) and back until it settles, at the end of the animation's duration.
export function spring(overshoot: number): string {
  const points = Array.from({ length: SAMPLES }, (_, i) => +springAt(overshoot, i / SAMPLES).toFixed(4));
  return `linear(${[...points, 1].join(', ')})`;
}

// Where that spring is at `t`, from 0 to 1 of the duration: 1 + overshoot at its first swing.
export function springAt(overshoot: number, t: number): number {
  const damping = dampingFor(Math.min(Math.max(overshoot, 0.001), 0.6));
  const decay = Math.log(1 / SETTLED);
  const frequency = (decay / damping) * Math.sqrt(1 - damping ** 2);
  const phase = damping / Math.sqrt(1 - damping ** 2);
  return 1 - Math.exp(-decay * t) * (Math.cos(frequency * t) + phase * Math.sin(frequency * t));
}

const SETTLED = 0.001; // the swing left at the end, as a part of the way
const SAMPLES = 64;

// The damping ratio of a spring whose first swing goes that far past its rest.
function dampingFor(overshoot: number): number {
  const log = Math.log(overshoot);
  return -log / Math.sqrt(Math.PI ** 2 + log ** 2);
}
