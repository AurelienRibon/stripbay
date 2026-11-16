<script setup lang="ts">
import { RotateCcw } from 'lucide-vue-next';
import { now } from '../lib/time';
import { gaugeTitle, resetTime, type UsageGauge } from '../lib/usage';

// One limit of the Claude plan: the thick arc is what is left of it, the thin one around it what is left of the time
// of its window. A thick arc shorter than the thin one goes faster than the clock.
defineProps<{ gauge: UsageGauge }>();

const ARC = 2 * Math.PI * 38;
const TIME = 2 * Math.PI * 45;

// The share of a circle drawn, the rest left empty.
function dash(percent: number, circumference: number): string {
  return `${(percent / 100) * circumference} ${circumference}`;
}
</script>

<template>
  <div class="limit" :class="`is-${gauge.tone}`" :title="gaugeTitle(gauge)">
    <div
      class="ring"
      role="meter"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="gauge.leftPercent"
      :aria-label="`${gauge.name} left`"
    >
      <svg viewBox="0 0 96 96" aria-hidden="true">
        <circle class="track" cx="48" cy="48" r="38" />
        <circle
          v-if="gauge.leftPercent > 0"
          class="arc"
          cx="48"
          cy="48"
          r="38"
          :stroke-dasharray="dash(gauge.leftPercent, ARC)"
        />
        <circle
          v-if="gauge.timeLeftPercent"
          class="time"
          cx="48"
          cy="48"
          r="45"
          :stroke-dasharray="dash(gauge.timeLeftPercent, TIME)"
        />
      </svg>
      <div class="center">
        <b class="num">{{ gauge.leftPercent }}%</b>
        <span>left</span>
      </div>
    </div>
    <span class="name">{{ gauge.name }}</span>
    <span v-if="gauge.resetsAt" class="reset">
      <RotateCcw />
      <span>
        Resets <b>{{ resetTime(gauge, now) }}</b>
      </span>
    </span>
  </div>
</template>

<style scoped>
.limit {
  --tone: var(--ink);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  text-align: center;
}

.limit.is-amber {
  --tone: var(--amber);
}

.limit.is-red {
  --tone: var(--red);
}

.ring {
  position: relative;
  width: 92px;
  height: 92px;
  margin-bottom: 6px;
}

.ring svg {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}

circle {
  fill: none;
  stroke-linecap: round;
  transition:
    stroke-dasharray 800ms var(--ease-out),
    stroke 250ms var(--ease-out);
}

.track {
  stroke: color-mix(in srgb, var(--ink) 8%, transparent);
  stroke-width: 8;
}

.arc {
  stroke: var(--tone);
  stroke-width: 8;
}

.time {
  stroke: var(--ink-4);
  stroke-width: 2;
}

.center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.center b {
  color: var(--tone);
  font-size: 1.25rem;
  font-weight: 650;
  letter-spacing: -0.02em;
  line-height: 1.1;
}

.center span {
  color: var(--ink-3);
  font-size: 0.6875rem;
}

.name {
  font-size: var(--text-sm);
  font-weight: 600;
}

.reset {
  display: flex;
  justify-content: center;
  gap: 6px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  line-height: 1.35;
}

.reset svg {
  width: 12px;
  height: 12px;
  margin-top: 2px;
  flex: none;
}

.reset b {
  font-weight: 600;
}

@media (prefers-reduced-motion: reduce) {
  circle {
    transition: none;
  }
}
</style>
