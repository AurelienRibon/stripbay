<script setup lang="ts">
import { computed } from 'vue';
import { localZone, now, timeUntil } from '../lib/time';

// The time a scheduled agent starts, picked in the owner's own zone, which it names. `value`: the local wall time,
// as a datetime-local input holds it ("2026-11-28T09:00"). Under it, how far off that is, or that it is past.
const value = defineModel<string>({ required: true });

const at = computed(() => (value.value ? new Date(value.value).toISOString() : null));
const past = computed(() => at.value !== null && Date.parse(at.value) <= now.value);
</script>

<template>
  <label class="start">
    <span class="head">
      <span class="label">Starts</span>
      <span class="zone">{{ localZone() }}</span>
    </span>
    <input v-model="value" type="datetime-local" class="field num" required />
    <span :class="['until', { past }]">
      <template v-if="!at">Pick a day and a time</template>
      <template v-else-if="past">That time is past</template>
      <template v-else>Launches by itself {{ timeUntil(at, now) }}</template>
    </span>
  </label>
</template>

<style scoped>
.start {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-size: var(--text-sm);
}

.label {
  color: var(--ink-2);
  font-weight: 500;
}

.zone {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.field {
  height: 32px;
}

.until {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.until.past {
  color: var(--red);
}
</style>
