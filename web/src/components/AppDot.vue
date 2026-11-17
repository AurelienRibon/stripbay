<script setup lang="ts">
import { vTooltip } from '../composables/tooltip';
import WorkingCount from './WorkingCount.vue';

// An app's color. Given how many of its agents are working, it pings while any is and shows how many inside:
// room for a digit only at 16px, as in the sidebar.
defineProps<{ color: string; size?: number; working?: number }>();
</script>

<template>
  <span
    :class="['app-dot', { working }]"
    :style="{ '--dot': color, '--size': `${size ?? 8}px` }"
    v-tooltip="working ? `${working} ${working === 1 ? 'agent' : 'agents'} working` : undefined"
    aria-hidden="true"
  >
    <WorkingCount v-if="working !== undefined" :value="working" class="count" />
  </span>
</template>

<style scoped>
.app-dot {
  position: relative;
  flex: none;
  display: inline-block;
  width: var(--size);
  height: var(--size);
  border-radius: 50%;
  background: var(--dot);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 12%, transparent);
}

/* The digit clips at the edge of the dot as it moves. White on a dark color, near black on a light one. */
.count {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: 50%;
  color: oklch(from var(--dot) clamp(0.2, (0.67 - l) * 100, 1) 0 0);
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.02em;
}

.working::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: var(--dot);
  animation: ping 2.4s var(--ease-out) infinite;
}

@keyframes ping {
  from {
    transform: scale(1);
    opacity: 0.45;
  }
  70%,
  to {
    transform: scale(1.8);
    opacity: 0;
  }
}
</style>
