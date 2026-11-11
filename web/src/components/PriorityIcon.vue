<script setup lang="ts">
import { computed } from 'vue';
import type { Priority } from '../../../src/core/types';
import { PRIORITY_META } from '../lib/meta';

// Signal bars: low 1, normal 2, high 3. Urgent is a filled red square.
const props = defineProps<{ priority: Priority }>();

const level = computed(() => ({ urgent: 3, high: 3, normal: 2, low: 1 })[props.priority]);
const BARS = [
  { x: 1.5, height: 4 },
  { x: 5.75, height: 7 },
  { x: 10, height: 10 },
];
</script>

<template>
  <svg
    class="priority-icon"
    width="14"
    height="14"
    viewBox="0 0 14 14"
    role="img"
    :aria-label="PRIORITY_META[priority].label"
  >
    <template v-if="priority === 'urgent'">
      <rect x="0.5" y="0.5" width="13" height="13" rx="3.5" class="urgent" />
      <path d="M7 3.6 V7.8 M7 10.2 V10.4" class="mark" />
    </template>
    <rect
      v-for="(bar, index) in BARS"
      v-else
      :key="bar.x"
      :x="bar.x"
      :y="12 - bar.height"
      width="2.5"
      :height="bar.height"
      rx="0.8"
      :class="index < level ? 'on' : 'off'"
    />
  </svg>
</template>

<style scoped>
.priority-icon {
  flex: none;
}

.on {
  fill: var(--ink-2);
}

.off {
  fill: var(--line-strong);
}

.urgent {
  fill: var(--red);
}

.mark {
  stroke: light-dark(#fff, #1a0d0a);
  stroke-width: 1.8;
  stroke-linecap: round;
}
</style>
