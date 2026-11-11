<script setup lang="ts">
import { Paperclip, X } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { TicketStatus } from '../../../src/core/types';
import { useDraft } from '../composables/drafts';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { addEntry, updateTicket } from '../lib/api';
import { commentEntry } from '../lib/entry';
import { formatBytes } from '../lib/format';

// Writes a user comment (markdown, pasted or dropped files), then optionally moves the ticket to
// `then`: answering a question or sending work back both reopen it as todo for an agent.
const props = defineProps<{
  ticketId: string;
  submitLabel: string;
  placeholder: string;
  then?: TicketStatus;
  requireText?: boolean;
  autofocus?: boolean;
  rows?: number;
  compact?: boolean; // one line until focused, for lists of composers
}>();
const emit = defineEmits<{ done: [] }>();

interface Pending {
  id: number;
  file: File;
  preview: string | null; // object URL for images
}

let nextId = 0;
const text = useDraft(() => props.ticketId, props.submitLabel);
const files = ref<Pending[]>([]);
const sending = ref(false);
const dragging = ref(false);
const focused = ref(false);
const form = ref<HTMLFormElement>();
const field = ref<HTMLTextAreaElement>();
const picker = ref<HTMLInputElement>();

const expanded = computed(() => !props.compact || focused.value || text.value !== '' || files.value.length > 0);

const canSend = computed(
  () => !sending.value && (text.value.trim() !== '' || (!props.requireText && files.value.length > 0)),
);

onMounted(() => {
  if (props.autofocus) field.value?.focus();
});
onBeforeUnmount(() => files.value.forEach(revoke));

async function send(): Promise<void> {
  if (!canSend.value) return;
  sending.value = true;
  const attached = files.value.map((pending) => pending.file);
  const posted = await attempt(async () => {
    await addEntry(props.ticketId, commentEntry(text.value, attached), attached);
    if (props.then) await updateTicket(props.ticketId, { status: props.then });
    return true;
  });
  sending.value = false;
  if (!posted) return;
  text.value = '';
  files.value.forEach(revoke);
  files.value = [];
  requestRefresh();
  emit('done');
}

function addFiles(list: FileList | null | undefined): void {
  const added = [...(list ?? [])].map((file) => ({
    id: nextId++,
    file,
    preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
  }));
  files.value = [...files.value, ...added];
}

function remove(pending: Pending): void {
  revoke(pending);
  files.value = files.value.filter((candidate) => candidate !== pending);
}

function onPaste(event: ClipboardEvent): void {
  const pasted = event.clipboardData?.files;
  if (!pasted?.length) return;
  event.preventDefault();
  addFiles(pasted);
}

function onDrop(event: DragEvent): void {
  dragging.value = false;
  addFiles(event.dataTransfer?.files);
}

function onFocusOut(event: FocusEvent): void {
  if (!(event.relatedTarget instanceof Node && form.value?.contains(event.relatedTarget))) focused.value = false;
}

function onPick(): void {
  addFiles(picker.value?.files);
  if (picker.value) picker.value.value = '';
}
</script>

<script lang="ts">
function revoke(pending: { preview: string | null }): void {
  if (pending.preview) URL.revokeObjectURL(pending.preview);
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
    @drop.prevent="onDrop"
  >
    <textarea
      ref="field"
      v-model="text"
      class="text"
      :rows="expanded ? (rows ?? 3) : 1"
      :placeholder="placeholder"
      :aria-label="placeholder"
      @paste="onPaste"
      @keydown.meta.enter.prevent="send"
      @keydown.ctrl.enter.prevent="send"
    />

    <ul v-if="files.length" class="files">
      <li v-for="pending in files" :key="pending.id" class="file">
        <img v-if="pending.preview" :src="pending.preview" alt="" class="thumb" />
        <Paperclip v-else class="clip" />
        <span class="name truncate">{{ pending.file.name }}</span>
        <span class="size num">{{ formatBytes(pending.file.size) }}</span>
        <button
          type="button"
          class="btn btn-ghost btn-sm btn-icon"
          :aria-label="`Remove ${pending.file.name}`"
          @click="remove(pending)"
        >
          <X />
        </button>
      </li>
    </ul>

    <div v-show="expanded" class="bar">
      <button type="button" class="btn btn-ghost btn-sm" @click="picker?.click()">
        <Paperclip />
        Attach
      </button>
      <input ref="picker" type="file" multiple hidden @change="onPick" />
      <span class="hint">Markdown. Paste or drop images.</span>
      <slot name="extra" />
      <button type="submit" class="btn btn-sm btn-primary" :disabled="!canSend">
        {{ submitLabel }}
        <kbd class="on-primary">⌘↵</kbd>
      </button>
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

.files {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 4px 8px;
  list-style: none;
}

.file {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 3px 4px 3px 3px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  font-size: var(--text-sm);
}

.thumb {
  width: 40px;
  height: 28px;
  border-radius: 3px;
  object-fit: cover;
}

.clip {
  width: 14px;
  height: 14px;
  margin: 0 6px;
  color: var(--ink-3);
}

.name {
  flex: 1;
}

.size {
  color: var(--ink-3);
}

.bar {
  display: flex;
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
