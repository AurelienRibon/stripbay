<script setup lang="ts">
import { Check } from 'lucide-vue-next';

// A step of the welcome page, on the thread that joins them: its number, a check once it is done. A step for later
// waits in grey. `note` sits next to the title: what is left of the step.
defineProps<{ number: number; title: string; state: 'done' | 'now' | 'later'; note?: string }>();
</script>

<template>
  <li :class="['step', state]">
    <span class="marker" aria-hidden="true">
      <Check v-if="state === 'done'" />
      <template v-else>{{ number }}</template>
    </span>
    <h3 class="title">
      <span v-if="state === 'done'" class="visually-hidden">Done:</span>
      {{ title }}
      <span v-if="note" class="note">{{ note }}</span>
    </h3>
    <div class="body"><slot /></div>
  </li>
</template>

<style scoped>
.step {
  position: relative;
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr);
  column-gap: var(--s4);
  padding-bottom: var(--s8);
}

.step:last-child {
  padding-bottom: 0;
}

/* The thread down to the next step. */
.step:not(:last-child)::before {
  content: '';
  position: absolute;
  top: 36px;
  bottom: 8px;
  left: 13.5px;
  width: 1px;
  background: var(--line-strong);
}

.marker {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--ink);
  color: var(--on-ink);
  font-size: var(--text-sm);
  font-weight: 600;
  transition:
    background-color 200ms var(--ease-out),
    color 200ms var(--ease-out);
}

.later .marker {
  background: transparent;
  color: var(--ink-3);
  box-shadow: inset 0 0 0 1px var(--line-strong);
}

.done .marker {
  background: var(--green-soft);
  color: var(--green);
}

.marker svg {
  width: 15px;
  height: 15px;
  stroke-width: 2.5;
}

.title {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-height: 28px;
  font-size: var(--text-xl);
}

.later .title {
  color: var(--ink-2);
}

.note {
  padding: 1px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 600;
}

.body {
  display: flex;
  grid-column: 2;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--s3);
  margin-top: 4px;
  color: var(--ink-2);
}

.body > :deep(*) {
  max-width: 64ch;
}
</style>
