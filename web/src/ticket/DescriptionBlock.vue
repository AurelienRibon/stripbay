<script setup lang="ts">
import { Pencil } from 'lucide-vue-next';
import { nextTick, ref, watch } from 'vue';
import AttachButton from '../components/AttachButton.vue';
import DictateButton from '../components/DictateButton.vue';
import MarkdownView from '../components/MarkdownView.vue';
import PendingFiles from '../components/PendingFiles.vue';
import { useAttachments } from '../composables/attachments';
import { useDictation } from '../composables/dictation';
import { toggleTask } from '../lib/markdown';

// The ticket body: rendered markdown with clickable task boxes, or a markdown editor. The draft is
// local, so a live refresh never overwrites what is being typed, and it stays open until saved. Files
// pasted or dropped in the editor (screenshots) are attached to the ticket when it is saved, pasted images
// numbered after the images it has (`taken`, the names of its files).
const props = defineProps<{
  ticketId: string;
  body: string;
  taken: readonly string[];
  save: (body: string) => Promise<boolean>;
  attach: (files: File[]) => Promise<boolean>;
}>();

const editing = ref(false);
const saving = ref(false);
const preview = ref(false);
const draft = ref('');
const field = ref<HTMLTextAreaElement>();
const attachments = useAttachments(() => props.taken);
const { pending, files, dragging } = attachments;
const dictation = useDictation(field);

// The dictation goes into the text: a dictation that starts or ends its recording shows it.
watch(dictation.state, (state) => {
  if (state !== 'idle') preview.value = false;
});

function edit(): void {
  draft.value = props.body;
  preview.value = false;
  editing.value = true;
  void nextTick(() => field.value?.focus());
}

async function commit(): Promise<void> {
  if (saving.value) return;
  saving.value = true;
  const saved = (await saveText()) && (await attachFiles());
  saving.value = false;
  if (saved) editing.value = false;
}

function cancel(): void {
  attachments.clear();
  editing.value = false;
}

async function saveText(): Promise<boolean> {
  return draft.value === props.body || props.save(draft.value);
}

async function attachFiles(): Promise<boolean> {
  if (!files.value.length) return true;
  const attached = await props.attach(files.value);
  if (attached) attachments.clear();
  return attached;
}
</script>

<template>
  <section class="description">
    <template v-if="editing">
      <div
        :class="['editor', { dragging }]"
        @paste="attachments.onPaste"
        @dragover.prevent="dragging = true"
        @dragleave.self="dragging = false"
        @drop.prevent="attachments.onDrop"
      >
        <MarkdownView v-if="preview" :source="draft || '*Empty description.*'" :ticket-id="ticketId" class="preview" />
        <textarea
          v-else
          ref="field"
          v-model="draft"
          class="field text"
          aria-label="Description"
          placeholder="Markdown: context, steps to reproduce, what done looks like. - [ ] makes a checklist. Paste or drop images."
          @keydown.meta.enter.prevent="commit"
          @keydown.esc.prevent.stop="cancel"
        />
      </div>
      <PendingFiles :items="pending" class="pending" @remove="attachments.remove" />
      <div class="actions">
        <span class="tools">
          <AttachButton @pick="attachments.add" />
          <DictateButton :dictation="dictation" />
        </span>
        <span class="spacer" />
        <div class="segmented tabs" role="group" aria-label="Description mode">
          <button type="button" :aria-pressed="!preview" @click="preview = false">Write</button>
          <button type="button" :aria-pressed="preview" @click="preview = true">Preview</button>
        </div>
        <button type="button" class="btn btn-sm btn-ghost" @click="cancel">Cancel</button>
        <button type="button" class="btn btn-sm btn-primary" :disabled="saving" @click="commit">Save</button>
      </div>
    </template>

    <template v-else-if="body.trim()">
      <MarkdownView :source="body" :ticket-id="ticketId" interactive @toggle-task="save(toggleTask(body, $event))" />
      <button type="button" class="btn btn-sm btn-ghost edit" @click="edit"><Pencil />Edit description</button>
    </template>

    <button v-else type="button" class="empty" @click="edit">
      <Pencil />
      Add a description: context, steps, what done looks like
    </button>
  </section>
</template>

<style scoped>
.description {
  position: relative;
}

.edit {
  margin: var(--s2) 0 0 -8px;
  color: var(--ink-3);
}

.empty {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  max-width: var(--frame-width);
  padding: 12px 14px;
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius-md);
  background: none;
  color: var(--ink-3);
  text-align: left;
  cursor: pointer;
}

.empty:hover {
  border-style: solid;
  color: var(--ink-2);
}

.empty svg {
  width: 14px;
  height: 14px;
}

.editor.dragging .text {
  border-color: var(--accent);
  border-style: dashed;
  background: var(--accent-soft);
}

.description .pending {
  margin-top: var(--s2);
}

.spacer {
  flex: 1;
}

.tabs {
  margin-right: var(--s2);
}

.tabs button {
  height: 22px;
  padding: 0 8px;
  font-size: var(--text-xs);
}

.text {
  min-height: 220px;
  max-height: 70vh;
  padding: 12px 14px;
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  line-height: 1.6;
  field-sizing: content;
}

/* As wide as the textarea it stands for: rendered markdown is capped at a reading width elsewhere. */
.preview {
  max-width: none;
  min-height: 220px;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
}

.actions {
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin-top: var(--s2);
}

.tools {
  display: flex;
  gap: 4px;
}
</style>
