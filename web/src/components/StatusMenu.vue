<script setup lang="ts">
import type { TicketStatus } from '../../../src/core/types';
import { STATUS_META, STATUSES } from '../lib/meta';
import OptionMenu from './OptionMenu.vue';
import StatusIcon from './StatusIcon.vue';

// The status of a ticket, as a chip (`labelled`) or a bare icon, that opens a menu to change it.
defineProps<{ status: TicketStatus; labelled?: boolean }>();
const emit = defineEmits<{ select: [status: TicketStatus] }>();

const options = STATUSES.map((value) => ({ value, label: STATUS_META[value].label }));
</script>

<template>
  <OptionMenu :options="options" :model-value="status" label="Change status" @select="emit('select', $event)">
    <template #trigger>
      <span v-if="labelled" :class="['chip', 'toned', `tone-${STATUS_META[status].tone}`]">
        <StatusIcon :status="status" />
        {{ STATUS_META[status].label }}
      </span>
      <span v-else class="icon-hit"><StatusIcon :status="status" /></span>
    </template>
    <template #option="{ value }"><StatusIcon :status="value" /></template>
  </OptionMenu>
</template>
