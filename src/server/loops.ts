import { nowIso } from '../core/db';
import type { BackgroundLoop } from '../core/types';

// The pieces of work the server repeats on its own, and when each last ran: the Journal page shows what runs.
export interface LoopBoard {
  // Adds a loop. The function returned marks a run of it as over. `state` says what it found, read when listed.
  add(name: string, everyMs: number, state?: () => string): () => void;
  list(): BackgroundLoop[];
}

export function loopBoard(): LoopBoard {
  const loops: Loop[] = [];
  return {
    add(name, everyMs, state = () => '') {
      const loop: Loop = { name, everyMs, state, lastRunAt: null };
      loops.push(loop);
      return () => {
        loop.lastRunAt = nowIso();
      };
    },
    list: () => loops.map(({ name, everyMs, lastRunAt, state }) => ({ name, everyMs, lastRunAt, state: state() })),
  };
}

interface Loop {
  name: string;
  everyMs: number;
  state: () => string;
  lastRunAt: string | null;
}
