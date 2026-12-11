<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';

// Strips of the rack piled up behind one line: how many, what they are in its words, and a click to lay them out
// under it.
defineProps<{ count: number; open: boolean }>();
const emit = defineEmits<{ toggle: [] }>();
</script>

<template>
  <button type="button" :class="['pile', { open }]" :aria-expanded="open" @click="emit('toggle')">
    <span class="head callsign num">+ {{ count }}</span>
    <span class="text truncate"><slot /></span>
    <ChevronDown aria-hidden="true" class="chevron" />
  </button>
</template>

<style scoped>
.pile {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr) auto;
  align-items: center;
  width: 100%;
  height: 38px;
  margin: 5px 0 7px;
  padding: 0;
  border: 1px solid var(--strip-line);
  border-radius: var(--radius-sm);
  background: var(--strip-rest);
  /* The edges of two more strips under it. */
  box-shadow:
    0 4px 0 -1px var(--strip-rest),
    0 4px 0 0 var(--strip-line),
    0 8px 0 -2px var(--strip-rest),
    0 8px 0 -1px var(--strip-line);
  color: var(--ink-2);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}

/* Laid out, nothing is left under it. */
.pile.open {
  margin-bottom: 0;
  box-shadow: none;
}

.pile:hover {
  background: var(--strip);
  color: var(--ink);
}

.pile:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

.head {
  display: flex;
  align-items: center;
  align-self: stretch;
  padding: 0 10px;
  border-right: 1px solid var(--strip-line);
  color: var(--ink-3);
  font-weight: 600;
}

.text {
  padding-left: 12px;
}

.chevron {
  width: 16px;
  height: 16px;
  margin: 0 10px;
  color: var(--ink-4);
  transition: rotate 200ms var(--ease-out);
}

.pile:hover .chevron {
  color: var(--ink-2);
}

.open .chevron {
  rotate: 180deg;
}
</style>
