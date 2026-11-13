<script setup lang="ts">
import { liveStatus } from '../lib/live-status';

// A running Claude Code session. It pings green while the session works on a turn, amber while it waits for the
// owner, and stays still otherwise.
defineProps<{ status: string }>();
</script>

<template>
  <span
    :class="['live-dot', { busy: status === 'busy', waiting: status === 'waiting' }]"
    :title="liveStatus(status).hint"
  />
</template>

<style scoped>
.live-dot {
  position: relative;
  flex: none;
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--green);
}

.busy::after,
.waiting::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: var(--green);
  animation: breathe 1.8s var(--ease-out) infinite;
}

.waiting::after {
  background: var(--amber);
}

@keyframes breathe {
  from {
    transform: scale(1);
    opacity: 0.6;
  }
  to {
    transform: scale(2.6);
    opacity: 0;
  }
}
</style>
