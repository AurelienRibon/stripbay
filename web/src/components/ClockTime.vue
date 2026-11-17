<script setup lang="ts">
import { vTooltip } from '../composables/tooltip';
import { absoluteTime, clockTime } from '../lib/time';

// A time of day, small and faint, with the full date on hover.
defineProps<{ at: string }>();
</script>

<template>
  <time class="clock-time num" :datetime="at" v-tooltip="absoluteTime(at)">{{ clockTime(at) }}</time>
</template>

<style scoped>
.clock-time {
  color: var(--ink-4);
  font-size: 11px;
  white-space: nowrap;
}
</style>
