<script setup lang="ts">
import { computed } from 'vue';
import { ticketBriefs } from '../composables/briefs';
import TicketFacts from './TicketFacts.vue';

// The tooltip of a ticket reference: where it stands, then its title. A ticket moved since shows its new id.
const props = defineProps<{ id: string }>();

ticketBriefs.load(props.id);

const brief = computed(() => ticketBriefs.get(props.id));
</script>

<template>
  <div class="ticket-tip">
    <template v-if="brief">
      <p v-if="brief.id !== id.toUpperCase()" class="faint">Now {{ brief.id }}</p>
      <TicketFacts :brief="brief" />
    </template>
    <p v-else-if="brief === null" class="faint">No ticket {{ id }}</p>
    <p v-else class="faint">{{ id }}…</p>
  </div>
</template>

<style scoped>
.ticket-tip {
  display: grid;
  gap: 3px;
  padding: 3px 1px;
  white-space: normal;
}

p {
  margin: 0;
}

.faint {
  color: color-mix(in srgb, currentColor 60%, transparent);
}
</style>
