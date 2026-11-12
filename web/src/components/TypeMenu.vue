<script setup lang="ts">
import type { TicketType } from '../../../src/core/types';
import { TYPE_META, TYPES } from '../lib/meta';
import AutoIcon from './AutoIcon.vue';
import OptionMenu from './OptionMenu.vue';
import TypeIcon from './TypeIcon.vue';

// `auto` offers to leave the type to Docket: `type` is null while it is left so.
defineProps<{ type: TicketType | null; labelled?: boolean; auto?: boolean }>();
const emit = defineEmits<{ select: [type: TicketType]; auto: [] }>();

const options = TYPES.map((value) => ({ value, label: TYPE_META[value].label }));
</script>

<template>
  <OptionMenu
    :options="options"
    :model-value="type"
    :auto="auto"
    label="Change type"
    @select="emit('select', $event)"
    @auto="emit('auto')"
  >
    <template #trigger>
      <span :class="labelled ? 'chip' : 'icon-hit'">
        <TypeIcon v-if="type" :type="type" />
        <AutoIcon v-else />
        <template v-if="labelled">{{ type ? TYPE_META[type].label : 'Auto type' }}</template>
      </span>
    </template>
    <template #option="{ value }"><TypeIcon :type="value" /></template>
  </OptionMenu>
</template>
