<script setup lang="ts">
import type { Priority } from '../../../src/core/types';
import { PRIORITIES, PRIORITY_META } from '../lib/meta';
import OptionMenu from './OptionMenu.vue';
import PriorityIcon from './PriorityIcon.vue';

defineProps<{ priority: Priority; labelled?: boolean }>();
const emit = defineEmits<{ select: [priority: Priority] }>();

const options = PRIORITIES.map((value) => ({ value, label: PRIORITY_META[value].label }));
</script>

<template>
  <OptionMenu :options="options" :model-value="priority" label="Change priority" @select="emit('select', $event)">
    <template #trigger>
      <span :class="labelled ? 'chip' : 'icon-hit'">
        <PriorityIcon :priority="priority" />
        <template v-if="labelled">{{ PRIORITY_META[priority].label }}</template>
      </span>
    </template>
    <template #option="{ value }"><PriorityIcon :priority="value" /></template>
  </OptionMenu>
</template>
