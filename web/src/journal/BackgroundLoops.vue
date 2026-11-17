<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import type { BackgroundLoop } from '../../../src/core/types';
import { vTooltip } from '../composables/tooltip';
import { absoluteTime, secondsAgo } from '../lib/time';
import { cadence } from './lines';

// What the server repeats on its own, and when each piece of work last ran: proof that it runs. Its clock ticks
// every second, the journal beside it does not have to.
defineProps<{ loops: BackgroundLoop[] }>();

const clock = ref(Date.now());
const timer = setInterval(() => (clock.value = Date.now()), 1000);
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <section class="loops">
    <h2 class="title">Background loops</h2>
    <p v-if="!loops.length" class="none">This server runs none.</p>
    <div v-for="loop in loops" :key="loop.name" class="loop">
      <span :class="['dot', { idle: !loop.lastRunAt }]" />
      <span class="what">
        <span class="name">{{ loop.name }}</span>
        <span class="about">{{ [cadence(loop.everyMs), loop.state].filter(Boolean).join(' · ') }}</span>
      </span>
      <time
        v-if="loop.lastRunAt"
        class="ran num"
        :datetime="loop.lastRunAt"
        v-tooltip="`Last run ${absoluteTime(loop.lastRunAt)}`"
      >
        {{ secondsAgo(Math.max(0, clock - Date.parse(loop.lastRunAt))) }}
      </time>
      <span v-else class="ran">not yet</span>
    </div>
  </section>
</template>

<style scoped>
.title {
  margin: 0 0 var(--s2);
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
}

.none {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.loop {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) auto;
  gap: 10px;
  align-items: center;
  padding: var(--s2) 0;
  border-top: 1px solid var(--line);
}

.loop:first-of-type {
  border-top: 0;
}

.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--green);
}

.dot.idle {
  background: var(--ink-4);
}

.what {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.name {
  color: var(--ink);
  font-size: var(--text-sm);
  font-weight: 500;
}

.about {
  overflow: hidden;
  color: var(--ink-3);
  font-size: var(--text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ran {
  color: var(--ink-3);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
}
</style>
