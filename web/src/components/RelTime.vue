<script setup lang="ts">
import { vTooltip } from '../composables/tooltip';
import { absoluteTime, now, relativeTime } from '../lib/time';

defineProps<{ at: string }>();
</script>

<template>
  <time class="rel-time num" :datetime="at" v-tooltip="absoluteTime(at)">{{ relativeTime(at, now) }}</time>
</template>

<style scoped>
.rel-time {
  white-space: nowrap;
}
</style>
