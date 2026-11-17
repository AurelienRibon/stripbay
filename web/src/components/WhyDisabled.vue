<script setup lang="ts">
import AppTooltip from './AppTooltip.vue';

// Wraps a control that may be unavailable: given a reason, it gets a tooltip saying why. A disabled button gets
// no hover, the tooltip's wrapper does.
defineProps<{ reason: string | null }>();
</script>

<template>
  <AppTooltip v-if="reason" :text="reason"><slot /></AppTooltip>
  <slot v-else />
</template>
