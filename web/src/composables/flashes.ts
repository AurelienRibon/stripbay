import { reactive, watch } from 'vue';
import type { TicketSummary } from '../../../src/core/types';

// Ticket id → how many times its row flashed: a new round replays the flash on a row still flashing.
export type Flashes = ReadonlyMap<string, number>;

const FLASH_MS = 2600; // as long as the flash animation of StatusGroup.vue

// Rows to flash in a list on screen: a ticket that appears in it (just added, by the owner or an agent),
// or whose title or description changes (a language model rewrote it). The first load of a list
// flashes nothing, nor does the list of another app.
export function useFlashes(list: () => TicketSummary[] | undefined): Flashes {
  const flashing = reactive(new Map<string, number>());
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let seen: Map<string, string> | null = null;

  function flash(id: string): void {
    clearTimeout(timers.get(id));
    flashing.set(id, (flashing.get(id) ?? 0) + 1);
    timers.set(
      id,
      setTimeout(() => flashing.delete(id), FLASH_MS),
    );
  }

  watch(
    list,
    (tickets) => {
      if (!tickets) {
        seen = null; // another app is loading
        return;
      }
      const next = new Map(tickets.map((ticket) => [ticket.id, wording(ticket)]));
      if (seen) for (const [id, words] of next) if (seen.get(id) !== words) flash(id);
      seen = next;
    },
    { immediate: true },
  );

  return flashing;
}

function wording(ticket: TicketSummary): string {
  return `${ticket.title}\n${ticket.body}`;
}
