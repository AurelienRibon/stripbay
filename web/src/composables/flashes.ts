import { reactive, watch } from 'vue';
import type { TicketSummary } from '../../../src/core/types';

// Key → how many times it flashed: a new round replays the animation on an element still animating.
export type Rounds = ReadonlyMap<string, number>;

export interface Flashes {
  rows: Rounds; // by ticket id
  groups: Rounds; // by group key: the icon of a group pings when a ticket lands in it
}

const FLASH_MS = 1800; // as long as the flash animation of StatusGroup.vue
const PING_MS = 1200; // as long as its ping animation

// What to flash in a list on screen: a ticket that appears in it (just added, by the owner or an agent),
// moves to another group (approved and merging, closed...), or whose title, description or priority changes.
// The group it lands in pings. The first load of a list flashes nothing, nor does the list of another app.
export function useFlashes(
  list: () => TicketSummary[] | undefined,
  groupOf: (ticket: TicketSummary) => string,
): Flashes {
  const rows = useRounds(FLASH_MS);
  const groups = useRounds(PING_MS);
  let seen: Map<string, Look> | null = null;

  watch(
    () => list()?.map((ticket) => ({ id: ticket.id, group: groupOf(ticket), words: wording(ticket) })),
    (looks) => {
      if (!looks) {
        seen = null; // another app is loading
        return;
      }
      const next = new Map(looks.map((look) => [look.id, look]));
      if (seen) for (const look of looks) compare(seen.get(look.id), look);
      seen = next;
    },
    { immediate: true },
  );

  function compare(before: Look | undefined, after: Look): void {
    if (before?.group !== after.group) groups.flash(after.group);
    if (before?.group !== after.group || before.words !== after.words) rows.flash(after.id);
  }

  return { rows: rows.rounds, groups: groups.rounds };
}

interface Look {
  id: string;
  group: string;
  words: string;
}

function wording(ticket: TicketSummary): string {
  return `${ticket.priority}\n${ticket.title}\n${ticket.body}`;
}

function useRounds(ms: number): { rounds: Rounds; flash: (key: string) => void } {
  const rounds = reactive(new Map<string, number>());
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  function flash(key: string): void {
    clearTimeout(timers.get(key));
    rounds.set(key, (rounds.get(key) ?? 0) + 1);
    timers.set(
      key,
      setTimeout(() => rounds.delete(key), ms),
    );
  }

  return { rounds, flash };
}
