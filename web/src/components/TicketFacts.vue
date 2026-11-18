<script setup lang="ts">
import type { TicketBrief } from '../../../src/core/types';
import { PRIORITY_META, STATUS_META, TYPE_META } from '../lib/meta';
import PriorityIcon from './PriorityIcon.vue';
import StatusIcon from './StatusIcon.vue';
import TypeIcon from './TypeIcon.vue';

// What a bubble says of a ticket: where it stands, then its title. The first line is always the same height, so
// the title starts at the same place for every ticket.
defineProps<{ brief: TicketBrief }>();
</script>

<template>
  <div class="ticket-facts">
    <p class="facts">
      <span class="fact"><StatusIcon :status="brief.status" :size="12" />{{ STATUS_META[brief.status].label }}</span>
      <span class="fact"><TypeIcon :type="brief.type" />{{ TYPE_META[brief.type].label }}</span>
      <span class="fact"><PriorityIcon :priority="brief.priority" />{{ PRIORITY_META[brief.priority].label }}</span>
    </p>
    <p class="title">{{ brief.title }}</p>
  </div>
</template>

<style scoped>
/* The bubble is the page's ink: its own colour, faded, rather than inks of the page, which would vanish on it. */
.ticket-facts {
  display: grid;
  gap: 3px;
}

p {
  margin: 0;
}

.title {
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.35;
  text-wrap: pretty;
}

.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
  margin-bottom: 2px;
  padding-bottom: 5px;
  border-bottom: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  color: color-mix(in srgb, currentColor 72%, transparent);
}

.fact {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.fact :deep(.on) {
  fill: currentColor;
}

.fact :deep(.off) {
  fill: color-mix(in srgb, currentColor 30%, transparent);
}
</style>
