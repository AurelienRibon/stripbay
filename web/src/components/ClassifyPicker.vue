<script setup lang="ts">
import { computed } from 'vue';
import type { Priority, TicketType } from '../../../src/core/types';
import { vTooltip } from '../composables/tooltip';
import { PRIORITIES, PRIORITY_META, TYPE_META, TYPES } from '../lib/meta';
import AutoIcon from './AutoIcon.vue';
import CardPopover from './CardPopover.vue';
import LevelSlider, { type Level } from './LevelSlider.vue';
import PriorityIcon from './PriorityIcon.vue';
import TypeIcon from './TypeIcon.vue';

// The type and the priority of the ticket being added, left to Stripbay (null) unless set: one quiet button beside
// the mic, its card holds both. The button shows the icons of what is set, the sparkle while all is left to Stripbay.
const type = defineModel<TicketType | null>('type', { required: true });
const priority = defineModel<Priority | null>('priority', { required: true });

const auto = computed(() => !type.value && !priority.value);
const title = computed(() => {
  const typeName = type.value ? TYPE_META[type.value].label : 'Type picked by Stripbay';
  const priorityName = priority.value
    ? `${PRIORITY_META[priority.value].label} priority`
    : 'priority picked by Stripbay';
  return `${typeName}, ${priorityName}`;
});
</script>

<template>
  <CardPopover label="Type and priority of the ticket">
    <template #trigger="{ open, toggle }">
      <button
        type="button"
        :class="['btn btn-ghost btn-sm', { 'btn-icon': auto, shown: open }]"
        :aria-label="title"
        aria-haspopup="dialog"
        :aria-expanded="open"
        v-tooltip="open ? undefined : title"
        @click="toggle"
      >
        <AutoIcon v-if="auto" />
        <TypeIcon v-if="type" :type="type" />
        <PriorityIcon v-if="priority" :priority="priority" />
      </button>
    </template>

    <section class="card">
      <div class="type-field">
        <div class="row">
          <span class="name">Type</span>
          <span v-if="type" class="value">{{ TYPE_META[type].label }}</span>
          <button type="button" class="auto" :aria-pressed="!type" v-tooltip="AUTO_TIP" @click="type = null">
            <AutoIcon />Auto
          </button>
        </div>
        <div class="types" role="radiogroup" aria-label="Type">
          <button
            v-for="option in TYPES"
            :key="option"
            type="button"
            role="radio"
            :class="['type', { current: option === type }]"
            :aria-checked="option === type"
            v-tooltip="TYPE_META[option].label"
            @click="type = option"
          >
            <TypeIcon :type="option" />
          </button>
        </div>
      </div>
      <LevelSlider v-model="priority" label="Priority" :levels="PRIORITY_LEVELS">
        <template #aside>
          <button type="button" class="auto" :aria-pressed="!priority" v-tooltip="AUTO_TIP" @click="priority = null">
            <AutoIcon />Auto
          </button>
        </template>
        <template #stop="{ level }"><PriorityIcon :priority="level.value" /></template>
      </LevelSlider>
    </section>
  </CardPopover>
</template>

<script lang="ts">
const AUTO_TIP = 'Left to Stripbay, which picks it from the text';

const PRIORITY_COLORS: Record<Priority, string> = {
  low: 'var(--ink-3)',
  normal: 'var(--ink-2)',
  high: 'var(--amber)',
  urgent: 'var(--red)',
};

// Least pressing first, as the slider heats up.
const PRIORITY_LEVELS: Level<Priority>[] = PRIORITIES.toReversed().map((value) => ({
  value,
  name: PRIORITY_META[value].label,
  color: PRIORITY_COLORS[value],
}));
</script>

<style scoped>
.shown {
  background: var(--surface-2);
}

.card {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s3);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-md);
  background: var(--surface);
}

.type-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.row {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-height: 26px;
}

.name {
  margin-right: auto;
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
}

.value {
  font-size: var(--text-md);
  font-weight: 600;
}

.types {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}

.type {
  display: grid;
  place-items: center;
  height: 28px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: none;
  cursor: pointer;
  transition:
    border-color 150ms var(--ease-out),
    background-color 150ms var(--ease-out);
}

.type:hover {
  border-color: var(--line-strong);
}

.type.current {
  border-color: var(--line-strong);
  background: var(--surface-2);
}

/* Off to the side of the field: pressed while Stripbay picks the value, a click hands it back to Stripbay. */
.auto {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px 0 5px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: none;
  color: var(--ink-3);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition:
    color 150ms var(--ease-out),
    background-color 150ms var(--ease-out);
}

.auto:hover {
  color: var(--ink);
}

.auto[aria-pressed='true'] {
  border-color: var(--line-strong);
  background: var(--surface-2);
  color: var(--ink);
}
</style>
