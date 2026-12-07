<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';

// A dashed line standing for the rows folded behind it: what they are, always in sight, and a click to unfold
// them below it.
defineProps<{ open: boolean }>();
const emit = defineEmits<{ toggle: [] }>();
</script>

<template>
  <button type="button" class="fold" :aria-expanded="open" @click="emit('toggle')">
    <slot />
    <ChevronDown aria-hidden="true" class="chevron" />
  </button>
</template>

<style scoped>
.fold {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px var(--s4);
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius-md);
  background: none;
  color: var(--ink-3);
  font-size: var(--text-sm);
  text-align: left;
  cursor: pointer;
}

.fold:hover {
  border-style: solid;
  color: var(--ink-2);
}

/* Under the chevrons of the rows: one edge to unfold anything in the list. */
.chevron {
  flex: none;
  width: 16px;
  height: 16px;
  margin: 0 2px 0 auto;
  transition: rotate 200ms var(--ease-out);
}

.fold[aria-expanded='true'] .chevron {
  rotate: 180deg;
}
</style>
