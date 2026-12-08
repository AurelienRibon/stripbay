<script setup lang="ts">
import { Pin } from 'lucide-vue-next';

// Says an artifact is pinned to the page of its app: unpinning is in its tooltip. Framed, on a picture: a round
// badge that reads on any image.
defineProps<{ framed?: boolean }>();
</script>

<template>
  <span :class="['pinned-mark', { framed }]" role="img" aria-label="Pinned"><Pin /></span>
</template>

<style scoped>
.pinned-mark {
  display: inline-grid;
  flex: none;
  place-items: center;
  color: var(--accent);
}

.pinned-mark svg {
  width: 13px;
  height: 13px;
  fill: currentColor;
}

.framed {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.framed svg {
  width: 10px;
  height: 10px;
}
</style>
