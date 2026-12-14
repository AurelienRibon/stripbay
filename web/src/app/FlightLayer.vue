<script setup lang="ts">
import { computed } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import TicketRow from '../components/TicketRow.vue';
import type { GroupKey } from './groups';
import type { Flight } from './scene';

// The rows in flight between two places of the list, above it. flight.ts plays their trips.
const props = defineProps<{ flights: Flight<GroupKey>[]; ticketOf: (id: string) => TicketSummary | undefined }>();

const flyers = computed(() => props.flights.map((flight) => ({ flight, ticket: props.ticketOf(flight.id) })));
</script>

<template>
  <div class="flights" aria-hidden="true">
    <div
      v-for="{ flight, ticket } in flyers"
      :key="flight.id"
      :data-flyer="flight.id"
      :class="['flyer', `tone-${flight.tone}`, { lifted: flight.lifted }]"
    >
      <TicketRow v-if="ticket" :ticket="ticket" :merged="flight.merged" />
    </div>
  </div>
</template>

<style scoped>
.flights {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

/* It wears the color of where it goes; lifted, it casts a shadow, until it sinks into a folded header. */
.flyer {
  position: absolute;
  top: 0;
  left: 0;
  height: 40px;
  overflow: hidden;
  border-radius: var(--radius-sm);
  background: var(--tone-soft);
  box-shadow: inset 3px 0 0 var(--tone);
  transition: box-shadow 260ms var(--ease-out);
  will-change: transform;
}

.flyer.lifted:not(.sinking) {
  box-shadow:
    inset 3px 0 0 var(--tone),
    0 0 0 1px color-mix(in srgb, var(--tone) 35%, transparent),
    var(--shadow-lg);
}

.flyer > * {
  width: var(--row-width);
  opacity: var(--row-opacity, 1);
}
</style>
