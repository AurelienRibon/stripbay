<script setup lang="ts">
import { ArrowRight, CornerDownLeft } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { AgentLaunch, Priority, TicketDetail, TicketType } from '../../../src/core/types';
import AgentPicker from './AgentPicker.vue';
import AttachButton from './AttachButton.vue';
import ClassifyPicker from './ClassifyPicker.vue';
import DictateButton from './DictateButton.vue';
import LoggedOutNote from './LoggedOutNote.vue';
import PendingFiles from './PendingFiles.vue';
import SteadyLabel from './SteadyLabel.vue';
import { useAttachments } from '../composables/attachments';
import { loggedOut } from '../composables/claudeLogin';
import { useDictation } from '../composables/dictation';
import { useDraft } from '../composables/drafts';
import { requestRefresh } from '../composables/live';
import { useStacked } from '../composables/stacked';
import { attempt } from '../composables/toast';
import { createTicket } from '../lib/api';
import { splitTitle } from '../lib/entry';

// A few words, type, priority, Enter: the fastest way to note a ticket. The field grows with what is
// typed (Shift+Enter starts a new line: the first line is the title, the rest the description) and takes
// pasted or dropped screenshots, enough on their own: the rewrite reads them. Type and priority start on auto
// (null): the server picks them from the text while it rewrites the ticket. A choice sticks between adds, except
// the agent to launch once it is rewritten: each ticket starts with none. The field is never disabled, so it
// keeps the focus and the next ticket can be typed right away. The text survives a reload, per app, or per
// `draftScope` when it is given: the new ticket popup keeps one text whatever the app picked.
// The controls stand beside a text of one line, and below a longer one, which then takes the whole width.
// Where the bar is narrow (`stacked`), they are always below: the first line belongs to the text.
const props = defineProps<{ appKey: string; stacked?: boolean; draftScope?: string }>();
const emit = defineEmits<{ created: [ticket: TicketDetail] }>();

const text = useDraft(() => props.draftScope ?? props.appKey, 'quick-add');
const type = ref<TicketType | null>(null);
const priority = ref<Priority | null>(null);
const agent = ref<AgentLaunch | null>(null);
const saving = ref(false);
const field = ref<HTMLTextAreaElement>();
const controls = ref<HTMLElement>();
const outgrown = useStacked(text, field, controls);
const stacked = computed(() => props.stacked || outgrown.value);
const dictation = useDictation(field);
const attachments = useAttachments();
const { pending, files, dragging } = attachments;
const written = computed(() => text.value.trim() !== '' || pending.value.length > 0);
const ready = computed(() => written.value && !saving.value && !loggedOut.value && dictation.state.value === 'idle');

async function add(): Promise<void> {
  const submitted = text.value;
  if (!ready.value) return;
  saving.value = true;
  const sent = pending.value;
  const ticket = await attempt(() =>
    createTicket(
      {
        app: props.appKey,
        ...splitTitle(submitted),
        type: type.value ?? undefined,
        priority: priority.value ?? undefined,
        agent: agent.value ?? undefined,
      },
      files.value,
    ),
  );
  saving.value = false;
  if (!ticket) return;
  if (text.value === submitted) text.value = ''; // keep what was typed meanwhile
  sent.forEach(attachments.remove); // and what was pasted meanwhile
  agent.value = null;
  requestRefresh();
  emit('created', ticket);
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
    :class="['quick-add', { dragging, stacked }]"
    @submit.prevent="add"
    @dragover.prevent="dragging = true"
    @dragleave.self="dragging = false"
    @drop.prevent="attachments.onDrop"
  >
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
    <div ref="controls" class="controls">
      <DictateButton :dictation="dictation" />
      <AttachButton @pick="attachments.add" />
      <ClassifyPicker v-model:type="type" v-model:priority="priority" />
      <AgentPicker v-model="agent" @picked="focus" />
      <button type="submit" class="btn btn-sm btn-primary" :disabled="!ready">
        <SteadyLabel :label="agent ? 'Start' : 'Add'" :labels="['Add', 'Start']" />
        <ArrowRight v-if="agent" />
        <CornerDownLeft v-else />
      </button>
    </div>
    <PendingFiles :items="pending" class="pending" @remove="attachments.remove" />
    <LoggedOutNote class="logged-out" />
  </form>
</template>

<style scoped>
/* Beside the text, the controls stay level with its first line. Below it, they close the field after the files. */
.quick-add {
  display: grid;
  grid-template: 'text controls' 'files files' 'note note' / minmax(0, 1fr) auto;
  column-gap: 6px;
  padding: 7px 7px 7px 14px;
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

.quick-add.stacked {
  grid-template: 'text' 'files' 'note' 'controls' / minmax(0, 1fr);
}

.controls {
  grid-area: controls;
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

.stacked .controls {
  flex-wrap: wrap;
  justify-content: flex-end;
  justify-self: end;
  margin-top: 6px;
}

.text {
  grid-area: text;
  min-height: 30px;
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

.logged-out {
  grid-area: note;
  padding: 6px 1px 0 0;
}

.quick-add .pending {
  grid-area: files;
  margin: 7px 0 0 -7px;
}
</style>
