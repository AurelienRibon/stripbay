<script setup lang="ts">
defineProps<{ color: string; size?: number }>();
</script>

<template>
  <span class="app-dot" :style="{ '--dot': color, '--size': `${size ?? 8}px` }" aria-hidden="true" />
</template>

<style scoped>
.app-dot {
  flex: none;
  display: inline-block;
  width: var(--size);
  height: var(--size);
  border-radius: 50%;
  background: var(--dot);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 12%, transparent);
}
</style>
