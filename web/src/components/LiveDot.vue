<script setup lang="ts">
// A running Claude Code session. It breathes while the session is busy.
defineProps<{ status: string }>();
</script>

<template>
  <span :class="['live-dot', { busy: status === 'busy' }]" :title="`Live session, ${status}`" />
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

.busy::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: var(--green);
  animation: breathe 1.8s var(--ease-out) infinite;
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
