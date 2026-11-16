<script setup lang="ts">
import { computed } from 'vue';
import { useResource } from '../composables/resource';
import { fetchUsage } from '../lib/api';
import { now } from '../lib/time';
import { usageGauge } from '../lib/usage';
import ClaudeMark from './ClaudeMark.vue';
import UsageRing from './UsageRing.vue';

// What is left of the owner's Claude plan, one ring per limit. Nothing shows without plan limits.
const usage = useResource(fetchUsage);

const gauges = computed(() => usage.data.value?.windows.map((window) => usageGauge(window, now.value)) ?? []);
</script>

<template>
  <section v-if="gauges.length" class="usage" aria-label="Claude usage left">
    <h2 class="head">
      <ClaudeMark class="mark" />
      <span>Claude</span>
      <span v-if="usage.data.value?.plan" class="plan">{{ usage.data.value.plan }}</span>
    </h2>
    <div class="rings">
      <UsageRing v-for="gauge in gauges" :key="gauge.name" :gauge="gauge" />
    </div>
  </section>
</template>

<style scoped>
.usage {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px 12px 16px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  box-shadow: var(--shadow-md);
}

.head {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: var(--text-sm);
  font-weight: 600;
}

.mark {
  width: 14px;
  height: 14px;
  color: var(--claude);
}

.plan {
  margin-left: auto;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--claude-soft);
  color: var(--claude);
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

/* Two rings a row: a third limit goes on a row of its own, centered. */
.rings {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 14px 8px;
}

.rings > * {
  width: calc(50% - 4px);
}
</style>
