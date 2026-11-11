<script setup lang="ts">
import type { TicketStatus } from '../../../src/core/types';
import { STATUS_META } from '../lib/meta';

// One glyph per status, read as progress: empty ring, half, three quarters, full.
defineProps<{ status: TicketStatus; size?: number }>();
</script>

<template>
  <svg
    :class="['status-icon', `tone-${STATUS_META[status].tone}`]"
    :width="size ?? 14"
    :height="size ?? 14"
    viewBox="0 0 14 14"
    role="img"
    :aria-label="STATUS_META[status].label"
  >
    <circle v-if="status === 'backlog'" cx="7" cy="7" r="5.75" class="ring" stroke-dasharray="1.9 1.6" />
    <circle v-else-if="status === 'todo'" cx="7" cy="7" r="5.75" class="ring" />
    <template v-else-if="status === 'doing'">
      <circle cx="7" cy="7" r="5.75" class="ring" />
      <path d="M7 3.5 A3.5 3.5 0 0 1 7 10.5 Z" class="fill" />
    </template>
    <template v-else-if="status === 'review'">
      <circle cx="7" cy="7" r="5.75" class="ring" />
      <path d="M7 3.5 A3.5 3.5 0 1 1 3.5 7 L7 7 Z" class="fill" />
    </template>
    <template v-else-if="status === 'blocked'">
      <circle cx="7" cy="7" r="6.5" class="fill" />
      <path d="M5.4 4.6 V9.4 M8.6 4.6 V9.4" class="mark" />
    </template>
    <template v-else-if="status === 'done'">
      <circle cx="7" cy="7" r="6.5" class="fill" />
      <path d="M4.4 7.2 L6.2 9 L9.6 5.2" class="mark" />
    </template>
    <template v-else>
      <circle cx="7" cy="7" r="6.5" class="fill" />
      <path d="M5 5 L9 9 M9 5 L5 9" class="mark" />
    </template>
  </svg>
</template>

<style scoped>
.status-icon {
  flex: none;
  color: var(--tone);
}

.ring {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
}

.fill {
  fill: currentColor;
}

.mark {
  fill: none;
  stroke: var(--surface);
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
