import { inject, provide, type InjectionKey } from 'vue';
import type { TicketEvent } from '../../../src/core/types';

// The side questions of the owner to the agent of a ticket (src/core/asides.ts) are asked where their answers show:
// on the page of the ticket, in its timeline. The page tells its composers so, with how to go down to the question
// just asked. Elsewhere (the sheet of the Overview) nothing would show the answer, and nothing is offered.

const KEY: InjectionKey<() => void> = Symbol('asides');

// For the ticket page. `goToAside`: down to the end of its timeline, where a question just asked sits.
export function provideAsides(goToAside: () => void): void {
  provide(KEY, goToAside);
}

// How to show the side question just asked, null where none can be asked.
export function useAsides(): (() => void) | null {
  return inject(KEY, null);
}

// The follow-ups of each side question that has some, oldest first, by the id of the question that opened their
// thread.
export function followUpsByThread(events: TicketEvent[]): Map<number, TicketEvent[]> {
  const threads = new Map<number, TicketEvent[]>();
  for (const event of events) {
    const thread = event.aside?.follows;
    if (thread) threads.set(thread, [...(threads.get(thread) ?? []), event]);
  }
  return threads;
}
