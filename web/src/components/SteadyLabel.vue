<script setup lang="ts">
import { computed } from 'vue';

// A label that keeps one width whatever it shows: every label it can take sits in the same grid cell, only the
// current one visible, so the widest sets the width and switching between them moves nothing around it. The slot
// (an icon) leads each label, so it stays beside the one shown.
const props = defineProps<{ label: string; labels: readonly string[] }>();

const layers = computed(() => [...new Set([props.label, ...props.labels])]);
</script>

<template>
  <span class="steady">
    <span v-for="layer in layers" :key="layer" :class="{ shown: layer === label }" :aria-hidden="layer !== label">
      <slot />{{ layer }}
    </span>
  </span>
</template>

<style scoped>
.steady {
  display: inline-grid;
  justify-items: center;
  gap: inherit;
}

.steady > span {
  grid-area: 1 / 1;
  display: inline-flex;
  align-items: center;
  gap: inherit;
  visibility: hidden;
}

.steady > .shown {
  visibility: visible;
}
</style>
