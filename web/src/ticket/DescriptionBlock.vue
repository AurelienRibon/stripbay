<script setup lang="ts">
import { Pencil } from 'lucide-vue-next';
import { nextTick, ref } from 'vue';
import MarkdownView from '../components/MarkdownView.vue';
import { toggleTask } from '../lib/markdown';

// The ticket body: rendered markdown with clickable task boxes, or a markdown editor. The draft is
// local, so a live refresh never overwrites what is being typed, and it stays open until saved.
const props = defineProps<{ body: string; save: (body: string) => Promise<boolean> }>();

const editing = ref(false);
const saving = ref(false);
const preview = ref(false);
const draft = ref('');
const field = ref<HTMLTextAreaElement>();

function edit(): void {
  draft.value = props.body;
  preview.value = false;
  editing.value = true;
  void nextTick(() => field.value?.focus());
}

async function commit(): Promise<void> {
  if (saving.value) return;
  if (draft.value === props.body) {
    editing.value = false;
    return;
  }
  saving.value = true;
  const saved = await props.save(draft.value);
  saving.value = false;
  if (saved) editing.value = false;
}
</script>

<template>
  <section class="description">
    <template v-if="editing">
      <div class="editor" data-unsaved>
        <div class="segmented tabs" role="group" aria-label="Description mode">
          <button type="button" :aria-pressed="!preview" @click="preview = false">Write</button>
          <button type="button" :aria-pressed="preview" @click="preview = true">Preview</button>
        </div>
        <MarkdownView v-if="preview" :source="draft || '*Empty description.*'" class="preview" />
        <textarea
          v-else
          ref="field"
          v-model="draft"
          class="field text"
          aria-label="Description"
          placeholder="Markdown: context, steps to reproduce, what done looks like. - [ ] makes a checklist."
          @keydown.meta.enter.prevent="commit"
          @keydown.esc.prevent.stop="editing = false"
        />
      </div>
      <div class="actions">
        <button type="button" class="btn btn-sm btn-ghost" @click="editing = false">Cancel</button>
        <button type="button" class="btn btn-sm btn-primary" :disabled="saving" @click="commit">Save</button>
      </div>
    </template>

    <template v-else-if="body.trim()">
      <MarkdownView :source="body" interactive @toggle-task="save(toggleTask(body, $event))" />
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

.editor {
  position: relative;
}

.tabs {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 1;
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

.preview {
  min-height: 220px;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--s2);
  margin-top: var(--s2);
}
</style>
