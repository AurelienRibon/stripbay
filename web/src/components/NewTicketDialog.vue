<script setup lang="ts">
import { X } from 'lucide-vue-next';
import { computed, nextTick, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { Priority, TicketStatus, TicketType } from '../../../src/core/types';
import { useAttachments } from '../composables/attachments';
import { requestRefresh } from '../composables/live';
import { useOverlay } from '../composables/overlay';
import { visibleApps, visibleAppsByKey } from '../composables/privacy';
import { createTicket } from '../lib/api';
import { PRIORITIES, PRIORITY_META, TYPE_META, TYPES } from '../lib/meta';
import AppDot from './AppDot.vue';
import AttachButton from './AttachButton.vue';
import MarkdownView from './MarkdownView.vue';
import ModalDialog from './ModalDialog.vue';
import PendingFiles from './PendingFiles.vue';
import PriorityIcon from './PriorityIcon.vue';
import TypeIcon from './TypeIcon.vue';

// The full form, opened with `?new=1` or `?new=<appKey>` (the C shortcut, the sidebar button). Files
// pasted or dropped anywhere in it (screenshots) are kept with the ticket.
const overlay = useOverlay('new');
const router = useRouter();
const open = computed(() => overlay.value.value !== null);

const chosenApp = ref<string | null>(null);
const title = ref('');
const type = ref<TicketType>('feature');
const priority = ref<Priority>('normal');
const chosenStatus = ref<TicketStatus | null>(null);
const tags = ref('');
const body = ref('');
const preview = ref(false);
const saving = ref(false);
const error = ref('');
const titleField = ref<HTMLInputElement>();
const attachments = useAttachments();
const { pending, files, dragging } = attachments;

// Ideas start in the backlog, like on the command line, until a status is picked.
const status = computed(() => chosenStatus.value ?? (type.value === 'idea' ? 'backlog' : 'todo'));
// The app picked, else the app of `?new=<key>`, else the first one: always an app on screen.
const app = computed(
  () =>
    [chosenApp.value, overlay.value.value].find((key) => key !== null && visibleAppsByKey.value.has(key)) ??
    visibleApps.value[0]?.key ??
    '',
);

// The draft survives closing (Esc, a stray click): it is cleared once the ticket is created.
watch(
  open,
  (isOpen) => {
    if (!isOpen) return;
    error.value = '';
    void nextTick(() => titleField.value?.focus());
  },
  { immediate: true },
);

function reset(): void {
  chosenApp.value = null;
  title.value = '';
  type.value = 'feature';
  priority.value = 'normal';
  chosenStatus.value = null;
  tags.value = '';
  body.value = '';
  preview.value = false;
  error.value = '';
  attachments.clear();
}

async function submit(): Promise<void> {
  if (saving.value) return;
  if (!title.value.trim()) {
    error.value = 'Give the ticket a title.';
    titleField.value?.focus();
    return;
  }
  saving.value = true;
  error.value = '';
  try {
    const ticket = await createTicket(
      {
        app: app.value,
        title: title.value,
        type: type.value,
        priority: priority.value,
        status: status.value,
        body: body.value,
        tags: tags.value.split(','),
      },
      { files: files.value },
    );
    reset();
    requestRefresh();
    await router.push(`/t/${ticket.id}`);
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <ModalDialog :open="open" label="New ticket" @close="overlay.close()">
    <form
      :class="['form', { dragging }]"
      @submit.prevent="submit"
      @keydown.meta.enter.prevent="submit"
      @paste="attachments.onPaste"
      @dragover.prevent="dragging = true"
      @dragleave.self="dragging = false"
      @drop.prevent="attachments.onDrop"
    >
      <header class="head">
        <h2>New ticket</h2>
        <button type="button" class="btn btn-ghost btn-sm btn-icon" aria-label="Close" @click="overlay.close()">
          <X />
        </button>
      </header>

      <p v-if="!visibleApps.length" class="notice">
        Register an app first: <code>docket app add &lt;key&gt; --name &lt;Name&gt; --prefix &lt;P&gt;</code>
      </p>

      <div class="apps" role="radiogroup" aria-label="App">
        <button
          v-for="candidate in visibleApps"
          :key="candidate.key"
          type="button"
          role="radio"
          :aria-checked="app === candidate.key"
          :class="['app', { selected: app === candidate.key }]"
          @click="chosenApp = candidate.key"
        >
          <AppDot :color="candidate.color" />
          {{ candidate.name }}
        </button>
      </div>

      <input
        ref="titleField"
        v-model="title"
        class="field title"
        placeholder="Title: the outcome, in one sentence"
        aria-label="Title"
      />

      <div class="pickers">
        <div class="segmented" role="group" aria-label="Type">
          <button
            v-for="value in TYPES"
            :key="value"
            type="button"
            :aria-pressed="type === value"
            @click="type = value"
          >
            <TypeIcon :type="value" />
            {{ TYPE_META[value].label }}
          </button>
        </div>
        <div class="segmented" role="group" aria-label="Priority">
          <button
            v-for="value in PRIORITIES"
            :key="value"
            type="button"
            :aria-pressed="priority === value"
            :title="PRIORITY_META[value].label"
            @click="priority = value"
          >
            <PriorityIcon :priority="value" />
            {{ PRIORITY_META[value].label }}
          </button>
        </div>
        <div class="segmented" role="group" aria-label="Status">
          <button type="button" :aria-pressed="status === 'todo'" @click="chosenStatus = 'todo'">Todo</button>
          <button type="button" :aria-pressed="status === 'backlog'" @click="chosenStatus = 'backlog'">Backlog</button>
        </div>
      </div>

      <div class="body">
        <div class="body-tabs segmented" role="group" aria-label="Description mode">
          <button type="button" :aria-pressed="!preview" @click="preview = false">Write</button>
          <button type="button" :aria-pressed="preview" @click="preview = true">Preview</button>
        </div>
        <MarkdownView v-if="preview" :source="body || '*Nothing to preview.*'" class="preview" small />
        <textarea
          v-else
          v-model="body"
          class="field"
          rows="8"
          placeholder="Description in markdown: where, how to reproduce, what done looks like. Paste or drop images."
          aria-label="Description"
        />
      </div>
      <PendingFiles :items="pending" @remove="attachments.remove" />

      <input v-model="tags" class="field" placeholder="Tags, separated by commas" aria-label="Tags" />

      <footer class="foot">
        <AttachButton @pick="attachments.add" />
        <p class="error" role="alert">{{ error }}</p>
        <button type="button" class="btn btn-ghost" @click="overlay.close()">Cancel</button>
        <button type="submit" class="btn btn-primary" :disabled="saving || !app">
          Create ticket
          <kbd class="on-primary">⌘↵</kbd>
        </button>
      </footer>
    </form>
  </ModalDialog>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s5) var(--s6) var(--s6);
}

.form.dragging {
  outline: 2px dashed var(--accent);
  outline-offset: -6px;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--s1);
}

.head h2 {
  font-size: var(--text-xl);
}

.apps {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.app {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 28px;
  padding: 0 11px 0 9px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
}

.app:hover {
  border-color: var(--line-strong);
}

.app.selected {
  border-color: var(--ink);
  background: color-mix(in srgb, var(--ink) 7%, var(--surface));
  color: var(--ink);
  box-shadow: inset 0 0 0 1px var(--ink);
}

.title {
  height: 42px;
  font-size: var(--text-xl);
  font-weight: 500;
}

.pickers {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}

.body {
  position: relative;
}

.body-tabs {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 1;
}

.body-tabs button {
  height: 22px;
  padding: 0 8px;
  font-size: var(--text-xs);
}

.body textarea {
  min-height: 160px;
  padding-top: 10px;
  padding-right: 140px;
}

.preview {
  min-height: 160px;
  padding: 10px 140px 10px 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
}

.notice {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--amber-soft);
  color: var(--amber);
  font-size: var(--text-sm);
}

.foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--s2);
  margin-top: var(--s2);
}

.error {
  flex: 1;
  color: var(--red);
  font-size: var(--text-sm);
}

.on-primary {
  border-color: color-mix(in srgb, var(--on-ink) 30%, transparent);
  background: transparent;
  color: color-mix(in srgb, var(--on-ink) 70%, transparent);
}
</style>
