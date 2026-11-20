<script setup lang="ts">
import { Hand } from 'lucide-vue-next';

// The raised hand of an agent that needs the owner while it works on: a halo pings around it and it waves now and
// then, to catch the eye. Sized and colored by where it sits, the halo takes its color.
</script>

<template>
  <span class="raised-hand" aria-hidden="true"><Hand class="glyph" /></span>
</template>

<style scoped>
.raised-hand {
  flex: none;
  display: inline-grid;
  place-items: center;
}

.raised-hand::before,
.glyph {
  grid-area: 1 / 1;
}

.raised-hand::before {
  content: '';
  width: 100%;
  height: 100%;
  border-radius: 50%;
  background: currentColor;
  opacity: 0;
  animation: ping 1.6s var(--ease-out) infinite;
}

.glyph {
  width: 100%;
  height: 100%;
  transform-origin: 60% 90%;
  animation: wave 3.2s var(--ease-out) infinite;
}

@keyframes ping {
  from {
    transform: scale(0.9);
    opacity: 0.6;
  }
  to {
    transform: scale(2.2);
    opacity: 0;
  }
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
  .raised-hand::before,
  .glyph {
    animation: none;
  }
}
</style>
