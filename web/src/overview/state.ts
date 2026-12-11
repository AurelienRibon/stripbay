import { computed, ref, watch, type ComputedRef } from 'vue';
import { stripToHold, type Strip } from './strips';

// How the owner left the Overview, for as long as the app is open: back from a ticket, the page is as it was.

// Whether the calls that fold behind the fresh ones are shown.
export const olderShown = ref(false);

// Whether the tickets waiting on someone else are shown.
export const onOthersShown = ref(false);

// The key of the strip in hand.
export const inHand = ref<string | null>(null);
let place = 0; // where it is in the rack

// From a component's setup: the strip in hand among those of the rack, the first one until the owner picks
// another. An empty rack forgets nothing: it may only be loading.
export function useStripInHand(strips: () => Strip[]): ComputedRef<Strip | null> {
  watch(
    [strips, inHand],
    ([rack]) => {
      const strip = stripToHold(rack, inHand.value, place);
      if (!strip) return;
      inHand.value = strip.key;
      place = rack.indexOf(strip);
    },
    { immediate: true },
  );
  return computed(() => strips().find((strip) => strip.key === inHand.value) ?? null);
}

export function pickStrip(strip: Strip): void {
  inHand.value = strip.key;
}
