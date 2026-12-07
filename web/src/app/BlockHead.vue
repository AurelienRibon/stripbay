<script setup lang="ts">
import type { Component } from 'vue';

// The title of a block on the page of an app: its icon, its name, and a quiet note beside it (a count, a span).
defineProps<{ icon: Component; note?: string | number }>();
</script>

<template>
  <h2 class="block-head">
    <component :is="icon" class="icon" />
    <slot />
    <span v-if="note !== undefined" class="note num">{{ note }}</span>
  </h2>
</template>

<style scoped>
.block-head {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  margin-bottom: 4px;
  font-size: var(--text-md);
  font-weight: 600;
}

.icon {
  width: 14px;
  height: 14px;
  color: var(--ink-3);
}

.note {
  color: var(--ink-3);
  font-weight: 500;
}
</style>
