<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { TicketStatus } from '../../../src/core/types';
import { useAttachments } from '../composables/attachments';
import { useDictation } from '../composables/dictation';
import { useDraft } from '../composables/drafts';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { addEntry, handleRequest, updateTicket } from '../lib/api';
import { commentEntry, type WrittenComment } from '../lib/entry';
import AttachButton from './AttachButton.vue';
import DictateButton from './DictateButton.vue';
import PendingFiles from './PendingFiles.vue';

// Writes a user comment (markdown, pasted or dropped files), then optionally moves the ticket to
// `then`: answering a question or sending work back both reopen it as todo for an agent.
// With `handles`, it ends a request of the agent instead, with the comment or with nothing written.
// The `actions` slot replaces the hint and the send button by buttons of the caller, the `extra` one adds some
// before it: both get `take`, the comment being written, to post with what they do.
const props = defineProps<{
  ticketId: string;
  submitLabel: string;
  placeholder: string;
  then?: TicketStatus;
  handles?: number; // id of the request sending handles
  requireText?: boolean;
  autofocus?: boolean;
  rows?: number;
  compact?: boolean; // one line until focused, for lists of composers
}>();
const emit = defineEmits<{ done: [] }>();

const text = useDraft(() => props.ticketId, [props.submitLabel, props.handles].filter(Boolean).join(' '));
const attachments = useAttachments();
const { pending, files, dragging } = attachments;
const sending = ref(false);
const focused = ref(false);
const form = ref<HTMLFormElement>();
const field = ref<HTMLTextAreaElement>();
const dictation = useDictation(field);

// A dictation keeps the composer open: its button is the way to stop it.
const expanded = computed(
  () =>
    !props.compact || focused.value || text.value !== '' || files.value.length > 0 || dictation.state.value !== 'idle',
);

const written = computed(() => text.value.trim() !== '' || (!props.requireText && files.value.length > 0));
const canSend = computed(() => !sending.value && (written.value || props.handles !== undefined));

onMounted(() => {
  if (props.autofocus) field.value?.focus();
});

async function send(): Promise<void> {
  if (!canSend.value) return;
  sending.value = true;
  const attached = files.value;
  const comment = written.value ? commentEntry(text.value, attached) : null;
  const posted = await attempt(async () => {
    if (props.handles !== undefined) await handleRequest(props.handles, comment, attached);
    else if (comment) await addEntry(props.ticketId, comment, attached);
    if (props.then) await updateTicket(props.ticketId, { status: props.then });
    return true;
  });
  sending.value = false;
  if (!posted) return;
  empty();
  requestRefresh();
  emit('done');
}

// Null when nothing is written.
function take(): WrittenComment | null {
  if (!written.value) return null;
  const attached = files.value;
  return { entry: commentEntry(text.value, attached), files: attached, sent: empty };
}

function empty(): void {
  text.value = '';
  attachments.clear();
}

function onFocusOut(event: FocusEvent): void {
  if (!(event.relatedTarget instanceof Node && form.value?.contains(event.relatedTarget))) focused.value = false;
}
</script>

<template>
  <form
    ref="form"
    :class="['composer', { dragging, collapsed: !expanded }]"
    @submit.prevent="send"
    @focusin="focused = true"
    @focusout="onFocusOut"
    @dragover.prevent="dragging = true"
    @dragleave.self="dragging = false"
    @drop.prevent="attachments.onDrop"
  >
    <textarea
      ref="field"
      v-model="text"
      class="text"
      :rows="expanded ? (rows ?? 3) : 1"
      :placeholder="placeholder"
      :aria-label="placeholder"
      @paste="attachments.onPaste"
      @keydown.meta.enter.prevent="send"
      @keydown.ctrl.enter.prevent="send"
    />

    <PendingFiles :items="pending" class="pending" @remove="attachments.remove" />

    <div v-show="expanded" class="bar">
      <AttachButton @pick="attachments.add" />
      <DictateButton :dictation="dictation" />
      <slot name="actions" :take="take" :can-send="canSend">
        <span class="hint">Markdown. Paste or drop images.</span>
        <slot name="extra" :take="take" :can-send="canSend" />
        <button type="submit" class="btn btn-sm btn-primary" :disabled="!canSend">
          {{ submitLabel }}
          <kbd class="on-primary">⌘↵</kbd>
        </button>
      </slot>
    </div>
  </form>
</template>

<style scoped>
.composer {
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-md);
  background: var(--surface);
  transition:
    border-color 150ms var(--ease-out),
    box-shadow 150ms var(--ease-out);
}

.composer:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
}

.composer.dragging {
  border-color: var(--accent);
  border-style: dashed;
  background: var(--accent-soft);
}

.text {
  display: block;
  width: 100%;
  min-height: 64px;
  max-height: 360px;
  padding: 10px 12px 4px;
  border: 0;
  background: none;
  line-height: 1.5;
  resize: none;
  field-sizing: content;
}

.collapsed .text {
  min-height: 0;
  padding-bottom: 9px;
}

.text:focus {
  outline: none;
}

.text::placeholder {
  color: var(--ink-3);
}

.composer .pending {
  padding: 4px 8px;
}

.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 6px 6px 6px 4px;
}

.hint {
  flex: 1;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.on-primary {
  border-color: color-mix(in srgb, var(--on-ink) 30%, transparent);
  background: transparent;
  color: color-mix(in srgb, var(--on-ink) 70%, transparent);
}
</style>
