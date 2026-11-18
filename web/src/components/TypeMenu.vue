<script setup lang="ts">
import type { TicketType } from '../../../src/core/types';
import { TYPE_META, TYPES } from '../lib/meta';
import OptionMenu from './OptionMenu.vue';
import TypeIcon from './TypeIcon.vue';

defineProps<{ type: TicketType; labelled?: boolean }>();
const emit = defineEmits<{ select: [type: TicketType] }>();

const options = TYPES.map((value) => ({ value, label: TYPE_META[value].label }));
</script>

<template>
  <OptionMenu :options="options" :model-value="type" label="Change type" @select="emit('select', $event)">
    <template #trigger>
      <span :class="labelled ? 'chip' : 'icon-hit'">
        <TypeIcon :type="type" />
        <template v-if="labelled">{{ TYPE_META[type].label }}</template>
      </span>
    </template>
    <template #option="{ value }"><TypeIcon :type="value" /></template>
  </OptionMenu>
</template>
