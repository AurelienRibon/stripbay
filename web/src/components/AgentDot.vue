<script setup lang="ts">
import { vTooltip } from '../composables/tooltip';
import type { Presence } from '../lib/presence';

// Whether an agent hears the owner, at a glance. It pings green while a session listens, pings amber while one
// is stopped on him, pings red while one is stopped on an API error, and sits still in coral when a session is
// there that hears nothing. `neutral` is a running session no ticket knows.
defineProps<{ presence: Presence | 'neutral' }>();

const HINTS: Record<Presence | 'neutral', string> = {
  listening: 'An agent is listening: your comments reach it within seconds',
  'needs-you': 'An agent is waiting for you: a question or a permission prompt',
  stalled: 'An agent stopped on an API error: it does nothing until it is told to go on',
  deaf: 'No agent is listening: your comments wait until one claims the ticket again',
  neutral: 'A running Claude Code session',
};
</script>

<template>
  <span :class="['agent-dot', presence]" v-tooltip="HINTS[presence]" />
</template>

<style scoped>
.agent-dot {
  position: relative;
  flex: none;
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--green);
}

.deaf {
  background: var(--coral);
}

.neutral {
  background: var(--ink-4);
}

.listening::after,
.needs-you::after,
.stalled::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: var(--green);
  animation: breathe 1.8s var(--ease-out) infinite;
}

.needs-you,
.needs-you::after {
  background: var(--amber);
}

.stalled,
.stalled::after {
  background: var(--red);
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
