<script setup lang="ts">
import type { Key } from '../composables/keyTip';

// A keycap in the bubble of a tooltip, in its ink: light on the dark bubble, dark on the light one of the dark theme.
defineProps<{ k: Key }>();
</script>

<template>
  <kbd class="tip-key"><component :is="k.icon" v-if="k.icon" />{{ k.label }}</kbd>
</template>

<style scoped>
.tip-key {
  display: inline-flex;
  gap: 3px;
  height: 17px;
  vertical-align: middle;
  border-color: color-mix(in srgb, var(--canvas) 32%, transparent);
  background: color-mix(in srgb, var(--canvas) 10%, transparent);
  color: var(--canvas);
}

.tip-key svg {
  width: 11px;
  height: 11px;
}
</style>
