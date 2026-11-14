<script setup lang="ts">
import { CornerDownLeft } from 'lucide-vue-next';
import { ref } from 'vue';
import type { Priority, TicketType } from '../../../src/core/types';
import AttachButton from './AttachButton.vue';
import DictateButton from './DictateButton.vue';
import PendingFiles from './PendingFiles.vue';
import PriorityMenu from './PriorityMenu.vue';
import TypeMenu from './TypeMenu.vue';
import { useAttachments } from '../composables/attachments';
import { useDictation } from '../composables/dictation';
import { useDraft } from '../composables/drafts';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { createTicket } from '../lib/api';
import { splitTitle } from '../lib/entry';

// A few words, type, priority, Enter: the fastest way to note a ticket. The field grows with what is
// typed (Shift+Enter starts a new line: the first line is the title, the rest the description) and takes
// pasted or dropped screenshots. Type and priority start on auto (null): the server picks them from the
// text while it rewrites the ticket. A choice sticks between adds. The field is never disabled, so it
// keeps the focus and the next ticket can be typed right away. The text survives a reload, per app.
const props = defineProps<{ appKey: string }>();
const emit = defineEmits<{ created: [id: string] }>();

const text = useDraft(() => props.appKey, 'quick-add');
const type = ref<TicketType | null>(null);
const priority = ref<Priority | null>(null);
const saving = ref(false);
const field = ref<HTMLTextAreaElement>();
const dictation = useDictation(field);
const attachments = useAttachments();
const { pending, files, dragging } = attachments;

async function add(): Promise<void> {
  const submitted = text.value;
  if (!submitted.trim() || saving.value || dictation.state.value !== 'idle') return;
  saving.value = true;
  const sent = pending.value;
  const ticket = await attempt(() =>
    createTicket(
      {
        app: props.appKey,
        ...splitTitle(submitted),
        type: type.value ?? undefined,
        priority: priority.value ?? undefined,
      },
      files.value,
    ),
  );
  saving.value = false;
  if (!ticket) return;
  if (text.value === submitted) text.value = ''; // keep what was typed meanwhile
  sent.forEach(attachments.remove); // and what was pasted meanwhile
  requestRefresh();
  emit('created', ticket.id);
}

function focus(): void {
  field.value?.focus();
}

function dictate(): void {
  focus();
  if (dictation.state.value === 'idle') dictation.toggle();
}

function stopDictation(): void {
  if (dictation.state.value === 'recording') dictation.toggle();
}

defineExpose({ focus, dictate, stopDictation });

// Enter adds the ticket, Shift+Enter breaks the line. Enter that confirms an input method does neither.
function onEnter(event: KeyboardEvent): void {
  if (event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void add();
}
</script>

<template>
  <form
    :class="['quick-add', { dragging }]"
    @submit.prevent="add"
    @dragover.prevent="dragging = true"
    @dragleave.self="dragging = false"
    @drop.prevent="attachments.onDrop"
  >
    <div class="line">
      <textarea
        ref="field"
        v-model="text"
        class="text"
        rows="1"
        placeholder="Add a ticket: type it, press Enter"
        aria-label="New ticket"
        @keydown.enter="onEnter"
        @paste="attachments.onPaste"
      />
      <DictateButton :dictation="dictation" />
      <AttachButton compact @pick="attachments.add" />
      <TypeMenu :type="type" labelled auto @select="type = $event" @auto="type = null" />
      <PriorityMenu :priority="priority" labelled auto @select="priority = $event" @auto="priority = null" />
      <button
        type="submit"
        class="btn btn-sm btn-primary"
        :disabled="!text.trim() || saving || dictation.state.value !== 'idle'"
      >
        Add
        <CornerDownLeft />
      </button>
    </div>
    <PendingFiles :items="pending" class="pending" @remove="attachments.remove" />
  </form>
</template>

<style scoped>
.quick-add {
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

.quick-add.dragging {
  border-color: var(--accent);
  border-style: dashed;
  background: var(--accent-soft);
}

/* The controls stay at the top right, level with the first line, as the text grows. */
.line {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  min-height: 44px;
  padding: 7px 0;
}

.text {
  flex: 1;
  min-width: 0;
  max-height: 40vh;
  padding: 2px 0;
  border: 0;
  background: none;
  font-size: var(--text-lg);
  line-height: 1.45;
  resize: none;
  field-sizing: content;
}

.text:focus {
  outline: none;
}

.text::placeholder {
  color: var(--ink-3);
}

.quick-add .pending {
  margin-left: -7px;
  padding-bottom: 7px;
}
</style>
