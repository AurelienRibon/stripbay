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

// The type and the priority of the ticket being added, left to Docket (null) unless set: one quiet button beside
// the mic, its card holds both. The button shows the icons of what is set, the sparkle while all is left to Docket.
const type = defineModel<TicketType | null>('type', { required: true });
const priority = defineModel<Priority | null>('priority', { required: true });

const auto = computed(() => !type.value && !priority.value);
const title = computed(() => {
  const typeName = type.value ? TYPE_META[type.value].label : 'Type picked by Docket';
  const priorityName = priority.value ? `${PRIORITY_META[priority.value].label} priority` : 'priority picked by Docket';
  return `${typeName}, ${priorityName}`;
});
const priorityLevel = computed({
  get: () => priority.value ?? AUTO,
  set: (level: Priority | typeof AUTO) => (priority.value = level === AUTO ? null : level),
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
          <span class="value">{{ type ? TYPE_META[type].label : 'Auto' }}</span>
        </div>
        <div class="types" role="radiogroup" aria-label="Type">
          <button
            v-for="option in TYPE_OPTIONS"
            :key="option ?? AUTO"
            type="button"
            role="radio"
            :class="['type', { current: option === type }]"
            :aria-checked="option === type"
            v-tooltip="option ? TYPE_META[option].label : 'Auto: Docket picks it from the text'"
            @click="type = option"
          >
            <TypeIcon v-if="option" :type="option" />
            <AutoIcon v-else />
          </button>
        </div>
      </div>
      <LevelSlider v-model="priorityLevel" label="Priority" :levels="PRIORITY_LEVELS" />
    </section>
  </CardPopover>
</template>

<script lang="ts">
const AUTO = 'auto';

const TYPE_OPTIONS: (TicketType | null)[] = [null, ...TYPES];

const PRIORITY_COLORS: Record<Priority, string> = {
  low: 'var(--ink-3)',
  normal: 'var(--ink-2)',
  high: 'var(--amber)',
  urgent: 'var(--red)',
};

// Least pressing first, as the slider heats up; Auto before them all.
const PRIORITY_LEVELS: Level<Priority | typeof AUTO>[] = [
  { value: AUTO, name: 'Auto', color: 'var(--ink-3)' },
  ...PRIORITIES.toReversed().map((value) => ({
    value,
    name: PRIORITY_META[value].label,
    color: PRIORITY_COLORS[value],
  })),
];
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
  justify-content: space-between;
  min-height: 26px;
}

.name {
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
  grid-template-columns: repeat(5, minmax(0, 1fr));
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
</style>
