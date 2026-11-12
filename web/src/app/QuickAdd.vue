<script setup lang="ts">
import { CornerDownLeft } from 'lucide-vue-next';
import { ref } from 'vue';
import type { Priority, TicketType } from '../../../src/core/types';
import PriorityMenu from '../components/PriorityMenu.vue';
import TypeMenu from '../components/TypeMenu.vue';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { createTicket } from '../lib/api';

// Title, type, priority, Enter: the fastest way to note a ticket. Type and priority stick between adds.
// The field is never disabled, so it keeps the focus and the next title can be typed right away.
const props = defineProps<{ appKey: string }>();
const emit = defineEmits<{ created: [id: string] }>();

const title = ref('');
const type = ref<TicketType>('feature');
const priority = ref<Priority>('normal');
const saving = ref(false);

async function add(): Promise<void> {
  const submitted = title.value;
  if (!submitted.trim() || saving.value) return;
  saving.value = true;
  const ticket = await attempt(() =>
    createTicket(
      { app: props.appKey, title: submitted, type: type.value, priority: priority.value },
      { rewrite: true },
    ),
  );
  saving.value = false;
  if (!ticket) return;
  if (title.value === submitted) title.value = ''; // keep what was typed meanwhile
  requestRefresh();
  emit('created', ticket.id);
}
</script>

<template>
  <form class="quick-add" @submit.prevent="add">
    <input
      v-model="title"
      class="title"
      placeholder="Add a ticket: type a title, press Enter"
      aria-label="New ticket title"
    />
    <TypeMenu :type="type" labelled @select="type = $event" />
    <PriorityMenu :priority="priority" labelled @select="priority = $event" />
    <button type="submit" class="btn btn-sm btn-primary" :disabled="!title.trim() || saving">
      Add
      <CornerDownLeft />
    </button>
  </form>
</template>

<style scoped>
.quick-add {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 46px;
  padding: 0 7px 0 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  transition:
    border-color 150ms var(--ease-out),
    box-shadow 150ms var(--ease-out);
}

.quick-add:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
}

.title {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: none;
  font-size: var(--text-lg);
}

.title:focus {
  outline: none;
}

.title::placeholder {
  color: var(--ink-3);
}
</style>
