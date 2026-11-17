<script setup lang="ts">
import { computed } from 'vue';
import { ticketBriefs } from '../composables/briefs';
import { PRIORITY_META, STATUS_META, TYPE_META } from '../lib/meta';
import PriorityIcon from './PriorityIcon.vue';
import StatusIcon from './StatusIcon.vue';
import TypeIcon from './TypeIcon.vue';

// The tooltip of a ticket reference: its title, then where it stands. A ticket moved since shows its new id.
const props = defineProps<{ id: string }>();

const brief = computed(() => ticketBriefs.get(props.id));
</script>

<template>
  <div class="ticket-tip">
    <template v-if="brief">
      <p v-if="brief.id !== id.toUpperCase()" class="moved">Now {{ brief.id }}</p>
      <p class="title">{{ brief.title }}</p>
      <p class="facts">
        <span class="fact"><StatusIcon :status="brief.status" :size="12" />{{ STATUS_META[brief.status].label }}</span>
        <span class="fact"><TypeIcon :type="brief.type" />{{ TYPE_META[brief.type].label }}</span>
        <span class="fact"><PriorityIcon :priority="brief.priority" />{{ PRIORITY_META[brief.priority].label }}</span>
      </p>
    </template>
    <p v-else-if="brief === null" class="faint">No ticket {{ id }}</p>
    <p v-else class="faint">{{ id }}…</p>
  </div>
</template>

<style scoped>
/* The bubble is the page's ink: its own colour, faded, rather than inks of the page, which would vanish on it. */
.ticket-tip {
  display: grid;
  gap: 3px;
  padding: 3px 1px;
  white-space: normal;
}

p {
  margin: 0;
}

.title {
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.35;
  text-wrap: pretty;
  padding-bottom: 5px;
  margin-bottom: 2px;
  border-bottom: 1px solid color-mix(in srgb, currentColor 18%, transparent);
}

.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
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

.moved,
.faint {
  color: color-mix(in srgb, currentColor 60%, transparent);
}
</style>
