import { computed, ref, shallowReactive, watch, type ComputedRef } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import { retyping } from '../lib/retype';

// A title a language model just rewrote is retyped on screen instead of swapped (lib/retype.ts). The line typed
// is remembered while the model works, so a row drawn again meanwhile (moved to another group) still knows it.
// Every row of the ticket, in its place or in flight, shows the same letters: they share one run and one clock.

interface Run {
  title: string; // the one being typed
  frame: (elapsed: number) => string | null;
  start: number;
}

const typedLines = new Map<string, string>(); // ticket id → the line typed, while a model rewrites it
const runs = shallowReactive(new Map<string, Run>());
const clock = ref(0);
let ticking = false;

// The letters to show instead of the title of the ticket, null when its title shows as it is.
export function useRetypedTitle(ticket: () => TicketSummary): ComputedRef<string | null> {
  watch(
    () => [ticket().id, ticket().title, ticket().rewriting] as const,
    ([id, title, rewriting]) => follow(id, title, rewriting),
    { immediate: true },
  );
  return computed(() => {
    const run = runs.get(ticket().id);
    // Renamed again while it retypes: the latest title shows at once.
    return run?.title === ticket().title ? run.frame(clock.value - run.start) : null;
  });
}

function follow(id: string, title: string, rewriting: boolean): void {
  if (rewriting) {
    typedLines.set(id, title);
    return;
  }
  const typed = typedLines.get(id);
  if (typed === undefined) return;
  typedLines.delete(id);
  if (typed !== title && !matchMedia('(prefers-reduced-motion: reduce)').matches) start(id, typed, title);
}

function start(id: string, from: string, to: string): void {
  const now = performance.now();
  runs.set(id, { title: to, frame: retyping(from, to), start: now });
  clock.value = now;
  if (!ticking) {
    ticking = true;
    requestAnimationFrame(tick);
  }
}

// A hidden tab draws no frames: back on it, the clock jumps and the renames it missed are over.
function tick(at: number): void {
  clock.value = at;
  for (const [id, run] of runs) if (run.frame(at - run.start) === null) runs.delete(id);
  if (runs.size) requestAnimationFrame(tick);
  else ticking = false;
}
