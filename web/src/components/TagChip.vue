<script setup lang="ts">
// A tag in the color its app gave it, the same on every page. Neutral when its app is not known (yet).
// The slot follows the name: a remove button.
defineProps<{ name: string; color?: string }>();
</script>

<template>
  <span :class="['tag', { colored: color }]" :style="color ? { '--tag': color } : undefined">{{ name }}<slot /></span>
</template>
