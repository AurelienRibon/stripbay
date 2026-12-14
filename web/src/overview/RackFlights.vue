<script setup lang="ts">
import { computed } from 'vue';
import type { Flight } from '../app/scene';
import type { RackGroup } from './rackGlide';
import RackStrip from './RackStrip.vue';
import type { Strip } from './strips';

// The strips in flight between two places of the rack, above it. flight.ts plays their trips.
const props = defineProps<{ flights: Flight<RackGroup>[]; stripOf: (id: string) => Strip | undefined }>();

const flyers = computed(() => props.flights.map((flight) => ({ flight, strip: props.stripOf(flight.id) })));
</script>

<template>
  <div class="flights" aria-hidden="true" inert>
    <div
      v-for="{ flight, strip } in flyers"
      :key="flight.id"
      :data-flyer="flight.id"
      :class="['flyer', `tone-${flight.tone}`, { lifted: flight.lifted }]"
    >
      <RackStrip v-if="strip" :strip="strip" flying />
    </div>
  </div>
</template>

<style scoped>
/* Over the border of the rack, where flight.ts measures from. */
.flights {
  position: absolute;
  inset: -1px;
  z-index: 3;
  pointer-events: none;
}

/* It wears the color of where it goes; lifted, it casts a shadow, until it sinks into a pile. */
.flyer {
  position: absolute;
  top: 0;
  left: 0;
  height: var(--strip-height);
  border-radius: var(--radius-sm);
  transition: box-shadow 260ms var(--ease-out);
  will-change: transform;
}

.flyer.lifted:not(.sinking) {
  box-shadow:
    0 0 0 1px color-mix(in srgb, var(--tone) 35%, transparent),
    var(--shadow-lg);
}

.flyer > .strip {
  width: var(--row-width);
}

.flyer > .strip:not([data-liquid]) {
  background: var(--strip);
}

.flyer > .strip::after {
  content: '';
  position: absolute;
  inset: -1px;
  border-radius: inherit;
  background: color-mix(in srgb, var(--tone) 12%, transparent);
  box-shadow: inset 3px 0 0 var(--tone);
  pointer-events: none;
  transition: opacity 200ms var(--ease-out);
}

/* Still held by its join, which draws it (liquid.ts): it takes its colors once let go. */
.flyer:has([data-liquid]) {
  box-shadow: none;
}

.flyer > .strip[data-liquid]::after {
  opacity: 0;
}
</style>
