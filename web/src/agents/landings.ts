import { onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import { MS } from '../app/glide';
import type { Tone } from '../lib/meta';
import { GROUP_TONES, type Group } from './standing';

// The agents list never jumps, as the ticket list: an agent that changes group glides to its new place, and
// wears the color of where it lands for a moment so the eye finds it. Here are the rows wearing one.

// As long as the landing animation of AgentRow.vue: the trip, a hold, the fade.
export const LANDING_MS = MS.travel + MS.hold + 2400;

const NEW: Tone = 'blue';

// `groups`: the group of each agent on the page, by session id. The first list shows without motion.
export function useLandings(groups: () => ReadonlyMap<string, Group>): ShallowRef<ReadonlyMap<string, Tone>> {
  const landings = shallowRef<ReadonlyMap<string, Tone>>(new Map());
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let known: ReadonlyMap<string, Group> | null = null;

  watch(
    groups,
    (next) => {
      if (known) for (const [id, group] of next) if (known.get(id) !== group) land(id, known.has(id) ? group : null);
      if (next.size) known = next;
    },
    { immediate: true },
  );
  onScopeDispose(() => timers.forEach(clearTimeout));

  return landings;

  // `group` null: the agent is new on the page.
  function land(id: string, group: Group | null): void {
    set(id, group ? GROUP_TONES[group] : NEW);
    clearTimeout(timers.get(id));
    timers.set(
      id,
      setTimeout(() => set(id, null), LANDING_MS),
    );
  }

  function set(id: string, tone: Tone | null): void {
    const next = new Map(landings.value);
    if (tone) next.set(id, tone);
    else next.delete(id);
    landings.value = next;
  }
}
