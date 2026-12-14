<script setup lang="ts">
import { computed } from 'vue';
import { now } from '../lib/time';
import { callKind, type Call, type CallKind } from './calls';

// Where things stand, in one line above the rack, which counts the rest: what matters most, and the day. A new
// verdict takes the place of the last one, which fades out first.
const props = defineProps<{
  calls: Call[]; // what waits on the owner
  working: number; // how many tickets are in the hands of agents
}>();

const today = computed(() =>
  new Date(now.value).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
);
// What matters most: an agent stopped on the owner, then approved work that is stuck, then work to validate.
const verdict = computed(() => {
  const has = (kind: CallKind) => props.calls.some((call) => callKind(call) === kind);
  if (has('question') || has('request')) return 'Agents are waiting for your answer.';
  if (has('unmerged')) return 'An approved pull request is stuck.';
  if (has('review')) return 'Work is ready for your review.';
  return props.working ? 'All clear. Your agents are at work.' : 'All quiet. Nothing waits on you.';
});
</script>

<template>
  <header class="situation">
    <Transition name="verdict" mode="out-in">
      <p :key="verdict" class="verdict">{{ verdict }}</p>
    </Transition>
    <p class="day">{{ today }}</p>
  </header>
</template>

<style scoped>
/* The verdict is the title of the page: its first line sits on the header line, the day at its end. */
.situation {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--s4);
}

.verdict {
  font-size: var(--text-3xl);
  font-weight: var(--title-weight);
  line-height: var(--head-height);
  letter-spacing: var(--title-tracking);
  text-wrap: balance;
}

.verdict-leave-active {
  transition: opacity 140ms ease-in;
}

.verdict-enter-active {
  transition:
    opacity 320ms var(--ease-out),
    translate 320ms var(--ease-out);
}

.verdict-leave-to {
  opacity: 0;
}

.verdict-enter-from {
  opacity: 0;
  translate: 0 6px;
}

.day {
  flex: none;
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
}
</style>
