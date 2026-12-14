import { computed, ref, watch, type ComputedRef } from 'vue';
import { stripToHold, type Strip } from './strips';

// How the owner left the Overview, for as long as the app is open: back from a ticket, the page is as it was.

// Whether the calls that fold behind the fresh ones are shown.
export const olderShown = ref(false);

// Whether the tickets waiting on someone else are shown.
export const onOthersShown = ref(false);

// The key of the strip in hand. Null with an empty rack.
export const inHand = ref<string | null>(null);
let last: string | null = null; // the one held last: an empty rack forgets nothing, it may only be loading
let place = 0; // where it is in the rack

// Which way the hand went to the strip it holds: down the rack (1) or up (-1). The sheet turns that way.
export const handWay = ref<1 | -1>(1);

// From a component's setup: the strip in hand among those of the rack, the first one until the owner picks
// another.
export function useStripInHand(strips: () => Strip[]): ComputedRef<Strip | null> {
  watch(
    [strips, inHand],
    ([rack]) => {
      const strip = stripToHold(rack, inHand.value ?? last, place);
      inHand.value = strip?.key ?? null;
      if (!strip) return;
      const at = rack.indexOf(strip);
      // The strip that took the place of the one gone came up from below.
      if (strip.key !== last) handWay.value = at < place ? -1 : 1;
      last = strip.key;
      place = at;
    },
    { immediate: true },
  );
  return computed(() => strips().find((strip) => strip.key === inHand.value) ?? null);
}

export function pickStrip(strip: Strip): void {
  inHand.value = strip.key;
}
