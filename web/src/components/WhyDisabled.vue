<script setup lang="ts">
import { Ban } from 'lucide-vue-next';
import AppTooltip from './AppTooltip.vue';

// Wraps a control that may be unavailable. Its tooltip says what it does, and when there is a `reason`, why it
// cannot run right now, below, greyed. A disabled button gets no hover, the tooltip's wrapper does.
defineProps<{ hint: string; reason: string | null | undefined }>();
</script>

<template>
  <AppTooltip>
    <slot />
    <template #content>
      {{ hint }}
      <span v-if="reason" class="reason"><Ban />{{ reason }}</span>
    </template>
  </AppTooltip>
</template>

<style scoped>
.reason {
  display: flex;
  gap: 5px;
  align-items: baseline;
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px solid color-mix(in srgb, var(--canvas) 18%, transparent);
  color: color-mix(in srgb, var(--canvas) 62%, transparent);
  font-weight: 400;
}

.reason svg {
  flex: none;
  width: 11px;
  height: 11px;
  translate: 0 1px;
}
</style>
