<script setup lang="ts">
import { ArrowUp, Eye, EyeOff, Square, TextQuote, X } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import AttachButton from '../components/AttachButton.vue';
import DictateButton from '../components/DictateButton.vue';
import LoggedOutNote from '../components/LoggedOutNote.vue';
import PendingFiles from '../components/PendingFiles.vue';
import { useAttachments } from '../composables/attachments';
import { chat } from '../composables/chat';
import { loggedOut } from '../composables/claudeLogin';
import { useDictation } from '../composables/dictation';
import { useDraft } from '../composables/drafts';
import { KEYS, keyTip } from '../composables/keyTip';
import { vTooltip } from '../composables/tooltip';
import type { SeenView } from './view';

// Where the owner writes to the agent. What goes with his words shows above them, and he may take each off: the
// page he is on, the text he selected there. Screenshots are pasted, dropped or picked, as on a ticket. Enter
// sends, Shift+Enter breaks the line. While the agent works, the button stops it, and what is typed waits.
const props = defineProps<{ seen: SeenView | null; selection: string }>();
const emit = defineEmits<{ sent: []; 'drop-selection': [] }>();

const SELECTION_SHOWN = 48;
const SEND_TIP = keyTip([
  { keys: [KEYS.enter], action: 'Send the message' },
  { keys: [KEYS.shift, KEYS.enter], action: 'New line' },
]);

const text = useDraft(() => 'chat', 'message');
const attachments = useAttachments();
const { pending, files, dragging } = attachments;
const field = ref<HTMLTextAreaElement>();
const dictation = useDictation(field);
const shares = ref(true); // the page goes with the message
const seenTip = computed(() => {
  if (!props.seen) return null;
  if (!shares.value)
    return keyTip([{ keys: [KEYS.click], action: 'Tell it' }], 'The agent is not told what you look at.');
  return keyTip(
    [{ keys: [KEYS.click], action: 'Keep it to yourself' }],
    `The agent is told you are on ${props.seen.label}.`,
  );
});
const sending = ref(false);

const busy = chat.busy;
const written = computed(() => text.value.trim() !== '' || files.value.length > 0);
// A message may leave: the agent is on none, and no dictation is still to be written into this one.
const free = computed(() => !busy.value && !sending.value && !loggedOut.value && dictation.state.value === 'idle');
const ready = computed(() => written.value && free.value);
const quoted = computed(() => {
  const line = props.selection.replace(/\s+/g, ' ');
  return line.length > SELECTION_SHOWN ? `${line.slice(0, SELECTION_SHOWN)}…` : line;
});

async function send(): Promise<void> {
  const words = text.value;
  if (!free.value || (!words.trim() && !files.value.length)) return;
  focus(); // the button that sends leaves the page: the keys stay in the field
  sending.value = true;
  const sent = pending.value;
  const left = await chat.send({
    text: words,
    view: shares.value ? (props.seen?.view ?? null) : null,
    selection: props.selection,
    files: files.value,
  });
  sending.value = false;
  if (!left) return;
  if (text.value === words) text.value = ''; // keep what was typed meanwhile
  sent.forEach(attachments.remove);
  emit('sent');
}

function stop(): void {
  focus();
  void chat.stop();
}

function focus(): void {
  field.value?.focus();
}

defineExpose({ focus });

// Enter that confirms an input method neither sends nor breaks the line.
function onEnter(event: KeyboardEvent): void {
  if (event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void send();
}
</script>

<template>
  <form
    :class="['composer', { dragging }]"
    @submit.prevent="send()"
    @dragover.prevent="dragging = true"
    @dragleave.self="dragging = false"
    @drop.prevent="attachments.onDrop"
  >
    <div v-if="seen || selection" class="context">
      <button
        v-if="seen"
        type="button"
        :class="['tag', { off: !shares }]"
        :aria-pressed="shares"
        v-tooltip="seenTip"
        @click="shares = !shares"
      >
        <Eye v-if="shares" />
        <EyeOff v-else />
        <span class="truncate">{{ seen.label }}</span>
      </button>
      <span v-if="selection" class="tag" v-tooltip="'The text you selected on the page goes with your message.'">
        <TextQuote />
        <span class="truncate">{{ quoted }}</span>
        <button type="button" class="drop" aria-label="Leave the selection out" @click="emit('drop-selection')">
          <X />
        </button>
      </span>
    </div>

    <textarea
      ref="field"
      v-model="text"
      class="text"
      rows="1"
      placeholder="Ask, or tell it what to do"
      aria-label="Message to the agent"
      @keydown.enter="onEnter"
      @paste="attachments.onPaste"
    />

    <PendingFiles :items="pending" class="pending" @remove="attachments.remove" />

    <LoggedOutNote class="logged-out" />

    <div class="bar">
      <AttachButton @pick="attachments.add" />
      <DictateButton :dictation="dictation" />
      <span class="hint">Paste or drop screenshots</span>
      <button
        v-if="busy"
        type="button"
        class="btn btn-sm btn-icon"
        aria-label="Stop the agent"
        v-tooltip="'Stop the agent'"
        @click="stop"
      >
        <Square class="stop" />
      </button>
      <button
        v-else
        type="submit"
        class="btn btn-sm btn-icon btn-primary"
        aria-label="Send"
        v-tooltip="SEND_TIP"
        :disabled="!ready"
      >
        <ArrowUp />
      </button>
    </div>
  </form>
</template>

<style scoped>
.composer {
  margin: 0 var(--s3) var(--s3);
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

.context {
  display: flex;
  gap: 6px;
  min-width: 0;
  padding: 8px 8px 0;
}

/* What goes with the message: quiet, and struck out once taken off. */
.tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  height: 22px;
  padding: 0 8px 0 6px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: var(--text-xs);
  font-weight: 500;
}

button.tag {
  flex: none;
  max-width: 60%;
  cursor: pointer;
  transition: border-color 150ms var(--ease-out);
}

button.tag:hover {
  border-color: var(--line-strong);
}

.tag.off {
  background: none;
  color: var(--ink-3);
  text-decoration: line-through;
}

.tag svg {
  flex: none;
  width: 12px;
  height: 12px;
}

.drop {
  display: grid;
  place-items: center;
  flex: none;
  width: 16px;
  height: 16px;
  margin-right: -4px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--ink-3);
  cursor: pointer;
}

.drop:hover {
  background: color-mix(in srgb, var(--ink) 10%, transparent);
  color: var(--ink);
}

.text {
  display: block;
  width: 100%;
  max-height: 200px;
  padding: 10px 12px 2px;
  border: 0;
  background: none;
  line-height: 1.5;
  resize: none;
  field-sizing: content;
}

.text:focus {
  outline: none;
}

.text::placeholder {
  color: var(--ink-3);
}

.composer .pending {
  padding: 6px 8px 0;
}

.logged-out {
  padding: 4px 10px 0;
}

.bar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px 6px 4px;
}

.hint {
  flex: 1;
  padding-left: 4px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.stop {
  fill: currentColor;
}
</style>
