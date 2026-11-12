<script setup lang="ts">
import type { Priority } from '../../../src/core/types';
import { PRIORITIES, PRIORITY_META } from '../lib/meta';
import AutoIcon from './AutoIcon.vue';
import OptionMenu from './OptionMenu.vue';
import PriorityIcon from './PriorityIcon.vue';

// `auto` offers to leave the priority to Docket: `priority` is null while it is left so.
defineProps<{ priority: Priority | null; labelled?: boolean; auto?: boolean }>();
const emit = defineEmits<{ select: [priority: Priority]; auto: [] }>();

const options = PRIORITIES.map((value) => ({ value, label: PRIORITY_META[value].label }));
</script>

<template>
  <OptionMenu
    :options="options"
    :model-value="priority"
    :auto="auto"
    label="Change priority"
    @select="emit('select', $event)"
    @auto="emit('auto')"
  >
    <template #trigger>
      <span :class="labelled ? 'chip' : 'icon-hit'">
        <PriorityIcon v-if="priority" :priority="priority" />
        <AutoIcon v-else />
        <template v-if="labelled">{{ priority ? PRIORITY_META[priority].label : 'Auto priority' }}</template>
      </span>
    </template>
    <template #option="{ value }"><PriorityIcon :priority="value" /></template>
  </OptionMenu>
</template>
