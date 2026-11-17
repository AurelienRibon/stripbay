<script setup lang="ts">
import { Hand } from 'lucide-vue-next';

// The raised hand of an agent that needs the owner while it works on: it waves now and then to catch the eye.
// Sized and colored by where it sits.
</script>

<template>
  <Hand class="raised-hand" aria-hidden="true" />
</template>

<style scoped>
.raised-hand {
  flex: none;
  transform-origin: 60% 90%;
  animation: wave 3.2s var(--ease-out) infinite;
}

@keyframes wave {
  0%,
  62%,
  100% {
    transform: rotate(0);
  }
  70% {
    transform: rotate(-16deg);
  }
  78% {
    transform: rotate(12deg);
  }
  86% {
    transform: rotate(-10deg);
  }
  94% {
    transform: rotate(6deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .raised-hand {
    animation: none;
  }
}
</style>
