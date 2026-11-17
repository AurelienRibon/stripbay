<script setup lang="ts">
import { computed } from 'vue';
import { ticketBrief } from '../composables/ticketBriefs';
import { PRIORITY_META, STATUS_META, TYPE_META } from '../lib/meta';
import PriorityIcon from './PriorityIcon.vue';
import StatusIcon from './StatusIcon.vue';
import TypeIcon from './TypeIcon.vue';

// The tooltip of a ticket reference: its title, then where it stands. A ticket moved since shows its new id.
const props = defineProps<{ id: string }>();

const brief = computed(() => ticketBrief(props.id));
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
/* The bubble is ink on canvas, the opposite of the page: the icons take the colors of the opposite theme. */
.ticket-tip {
  color-scheme: dark;
  display: grid;
  gap: 3px;
  padding: 3px 1px;
  white-space: normal;
}

:root[data-theme='dark'] .ticket-tip {
  color-scheme: light;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .ticket-tip {
    color-scheme: light;
  }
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
  color: var(--ink-2);
}

.fact {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.moved,
.faint {
  color: var(--ink-3);
}
</style>
