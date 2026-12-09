<script setup lang="ts">
import { useId } from 'vue';

// A box of the Settings page, one per subject: its icon, its title with its state if it has one, what it does, its
// action at the end of the line if it has one (under it when the line is too narrow: what it says never wraps for
// it), then its parts. A large icon stands as tall as a title over two lines, without the tinted square.
defineProps<{ title: string; state?: { label: string; on: boolean }; largeIcon?: boolean }>();

const titleId = useId();
</script>

<template>
  <section class="card" :aria-labelledby="titleId">
    <header :class="['head', { acting: $slots.action }]">
      <span :class="['badge', { large: largeIcon }]"><slot name="icon" /></span>
      <div class="intro">
        <h2 :id="titleId">
          {{ title }}
          <span v-if="state" :class="['state', { on: state.on }]">{{ state.label }}</span>
        </h2>
        <p><slot name="intro" /></p>
      </div>
      <div v-if="$slots.action" class="action"><slot name="action" /></div>
    </header>
    <slot />
  </section>
</template>

<style scoped>
.card {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
  padding: var(--s5) var(--s6) var(--s6);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.head {
  display: flex;
  align-items: center;
  gap: var(--s4);
}

.badge {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-sm);
  background: var(--accent-soft);
  color: var(--accent);
}

.badge :slotted(svg) {
  width: 18px;
  height: 18px;
}

.badge.large {
  width: 64px;
  height: 64px;
  background: none;
}

.badge.large :slotted(svg) {
  width: 100%;
  height: 100%;
}

.intro h2 {
  display: flex;
  align-items: center;
  gap: var(--s2);
  font-size: var(--text-xl);
}

.intro p {
  max-width: 60ch;
  color: var(--ink-2);
  line-height: 1.4;
}

.head.acting {
  flex-wrap: wrap;
  row-gap: var(--s3);
}

.action {
  flex: none;
  margin-left: auto;
}

.state {
  padding: 1px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 600;
}

.state.on {
  background: var(--green-soft);
  color: var(--green);
}
</style>
