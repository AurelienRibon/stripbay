<script setup lang="ts">
import { Monitor, Moon, Sun } from 'lucide-vue-next';
import type { ThemeChoice } from '../../../src/core/ui-settings-rules';
import { setTheme, theme } from '../composables/theme';
import { vTooltip } from '../composables/tooltip';

const CHOICES: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: 'system', label: 'Follow the system', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
];
</script>

<template>
  <div class="segmented" role="group" aria-label="Theme">
    <button
      v-for="choice in CHOICES"
      :key="choice.value"
      type="button"
      v-tooltip="choice.label"
      :aria-label="choice.label"
      :aria-pressed="theme === choice.value"
      @click="setTheme(choice.value)"
    >
      <component :is="choice.icon" />
    </button>
  </div>
</template>

<style scoped>
.segmented button {
  padding: 0 8px;
}
</style>
