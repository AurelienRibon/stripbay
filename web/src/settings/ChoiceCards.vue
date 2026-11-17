<script setup lang="ts" generic="T extends string">
// One choice among a few, each a card with its name and who makes it on one line, what sets it apart on the next,
// three to a row. The chosen card stands out by its border and background. A click chooses at once; nothing can be
// chosen while the last choice saves.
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
      <span class="heading">
        <span class="name line">{{ choice.name }}</span>
        <span v-if="choice.by" class="by">{{ choice.by }}</span>
      </span>
      <span class="pitch line" :title="choice.pitch">{{ choice.pitch }}</span>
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
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 8px 10px;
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

.line {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* One line only: a maker that does not fit wraps out of sight, the name is never cut for it. */
.heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 5px;
  height: 1lh;
  overflow: hidden;
}

.name {
  font-weight: 600;
}

.by {
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.pitch {
  color: var(--ink-3);
  font-size: var(--text-xs);
}
</style>
