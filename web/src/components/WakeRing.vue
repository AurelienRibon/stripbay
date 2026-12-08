<script setup lang="ts">
import { AlarmClock } from 'lucide-vue-next';
import type { TicketSession } from '../../../src/core/types';
import { sessionLabel } from '../ticket/sessions';
import AppTooltip from './AppTooltip.vue';

// Wraps a button whose click wakes the agent of the ticket up: a blue ring around it, and a line in its tooltip
// that says so. `wakes`: the session the click restarts, null when it wakes nobody (an agent listens already, or
// none can be resumed): the button is then left as it is. `hint`: the tooltip of the button itself, if it has
// one, or the `hint` slot for one with markup. A disabled button gets no hover, the wrapper does.
defineProps<{ wakes: TicketSession | null | undefined; hint?: string | null }>();
</script>

<template>
  <AppTooltip :class="{ ring: wakes }">
    <slot />
    <template v-if="wakes || hint || $slots.hint" #content>
      <slot name="hint">{{ hint }}</slot>
      <span v-if="wakes" :class="['wakes', { below: hint || $slots.hint }]">
        <AlarmClock />Wakes the agent up: {{ sessionLabel(wakes) }} restarts in the background to read this.
      </span>
    </template>
  </AppTooltip>
</template>

<style scoped>
/* Hugs the button, whatever its fill: the keyboard focus is the outline, set apart from it. */
.ring :deep(.btn) {
  border-color: var(--blue);
  box-shadow:
    0 0 0 1px var(--blue),
    0 0 0 4px color-mix(in srgb, var(--blue) 18%, transparent);
}

.wakes {
  display: flex;
  gap: 5px;
  align-items: baseline;
}

.below {
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px solid color-mix(in srgb, var(--canvas) 18%, transparent);
}

.wakes svg {
  flex: none;
  width: 11px;
  height: 11px;
  translate: 0 1px;
}
</style>
