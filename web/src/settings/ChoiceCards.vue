<script setup lang="ts" generic="T extends string">
// One choice among a few, each a card with its name, who makes it and what sets it apart, three to a row. A click
// chooses at once; nothing can be chosen while the last choice saves.
interface Choice {
  value: T;
  name: string;
  by?: string;
  pitch: string;
}

defineProps<{ choices: Choice[]; chosen: T | null; label: string; saving: boolean }>();
defineEmits<{ choose: [value: T] }>();
</script>

<template>
  <div class="choices" role="radiogroup" :aria-label="label">
    <button
      v-for="choice in choices"
      :key="choice.value"
      type="button"
      role="radio"
      :aria-checked="chosen === choice.value"
      :class="['choice', { selected: chosen === choice.value }]"
      :disabled="saving"
      @click="$emit('choose', choice.value)"
    >
      <span class="dot" />
      <span class="name">
        {{ choice.name }}
        <span v-if="choice.by" class="by">{{ choice.by }}</span>
      </span>
      <span class="pitch">{{ choice.pitch }}</span>
    </button>
  </div>
</template>

<style scoped>
.choices {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--s2);
}

.choice {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  column-gap: 10px;
  row-gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--ink-2);
  text-align: left;
  cursor: pointer;
  transition:
    border-color 150ms var(--ease-out),
    background-color 150ms var(--ease-out);
}

.choice:hover {
  border-color: var(--line-strong);
}

.choice.selected {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--ink);
}

.choice:disabled {
  cursor: progress;
}

.dot {
  grid-row: span 2;
  width: 14px;
  height: 14px;
  border: 1.5px solid var(--line-strong);
  border-radius: 50%;
}

.selected .dot {
  border: 4px solid var(--accent);
}

.name {
  font-weight: 600;
}

.by {
  margin-left: 4px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.pitch {
  color: var(--ink-3);
  font-size: var(--text-xs);
}
</style>
