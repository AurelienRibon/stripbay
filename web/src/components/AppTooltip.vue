<script setup lang="ts">
import { vTooltip } from '../composables/tooltip';
import type { TooltipSide } from '../lib/tooltip-spot';

// The tooltip around whatever the default slot holds, for what `v-tooltip` cannot do: HTML content, given in the
// `content` slot (or plain `text`), and a disabled control, which gets no hover where its wrapper does.
withDefaults(defineProps<{ text?: string; side?: TooltipSide }>(), { text: undefined, side: 'top' });
</script>

<template>
  <span v-tooltip:[side]="$slots.content ?? text" class="tooltip-target"><slot /></span>
</template>

<style scoped>
.tooltip-target {
  display: inline-flex;
}
</style>
