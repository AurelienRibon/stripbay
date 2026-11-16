<script setup lang="ts">
import { computed } from 'vue';
import { useResource } from '../composables/resource';
import { fetchUsage } from '../lib/api';
import { now } from '../lib/time';
import { gaugeMeta, gaugeTitle, usageGauge } from '../lib/usage';
import ClaudeMark from './ClaudeMark.vue';

// What is left of the owner's Claude plan: each limit drains as it is used, and a tick marks how much of the time of
// its window is left. A bar short of its tick goes faster than the clock. Nothing shows without plan limits.
const usage = useResource(fetchUsage);

const gauges = computed(() => usage.data.value?.windows.map((window) => usageGauge(window, now.value)) ?? []);
const plan = computed(() => {
  const name = usage.data.value?.plan;
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : '';
});
</script>

<template>
  <section v-if="gauges.length" class="usage" aria-label="Claude usage left">
    <h2 class="head">
      <ClaudeMark class="mark" />
      <span>Claude</span>
      <span class="plan">{{ plan }}</span>
    </h2>
    <div v-for="gauge in gauges" :key="gauge.name" class="gauge" :class="`is-${gauge.tone}`" :title="gaugeTitle(gauge)">
      <div class="line">
        <span class="name">{{ gauge.name }}</span>
        <span class="meta truncate">{{ gaugeMeta(gauge, now) }}</span>
        <span class="left num">{{ gauge.leftPercent }}% left</span>
      </div>
      <div
        class="bar"
        role="meter"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="gauge.leftPercent"
        :aria-label="`${gauge.name} left`"
      >
        <span class="fill" :style="{ transform: `scaleX(${gauge.leftPercent / 100})` }" />
        <span v-if="gauge.timeLeftPercent !== null" class="tick" :style="{ left: `${gauge.timeLeftPercent}%` }" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.usage {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 0 8px;
}

.head {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.mark {
  width: 12px;
  height: 12px;
  color: var(--claude);
}

.plan {
  margin-left: auto;
  color: var(--ink-4);
}

.gauge {
  --fill: var(--ink-3);
  --figure: var(--ink-2);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.gauge.is-amber {
  --fill: var(--amber);
  --figure: var(--amber);
}

.gauge.is-red {
  --fill: var(--red);
  --figure: var(--red);
}

.line {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: var(--text-xs);
}

.name {
  color: var(--ink-2);
  font-weight: 500;
}

.meta {
  flex: 1;
  color: var(--ink-4);
}

.gauge.is-amber .meta {
  color: var(--amber);
}

.left {
  color: var(--figure);
  font-weight: 500;
}

.bar {
  position: relative;
  height: 4px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ink) 8%, transparent);
}

.fill {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: var(--fill);
  transform-origin: left;
  transition:
    transform 600ms var(--ease-out),
    background-color 250ms var(--ease-out);
}

/* The time left in the window: a bar that stops short of it is spending faster than the clock. */
.tick {
  position: absolute;
  top: -3px;
  width: 2px;
  height: 10px;
  margin-left: -1px;
  border-radius: 1px;
  background: var(--ink-2);
  box-shadow: 0 0 0 1.5px var(--chrome);
  transition: left 600ms var(--ease-out);
}

@media (prefers-reduced-motion: reduce) {
  .fill,
  .tick {
    transition: none;
  }
}
</style>
