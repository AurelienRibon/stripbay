<script setup lang="ts">
import { SquareTerminal } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { runsInTerminal } from '../../../src/core/resume-rules';
import type { RequestVerdict, TicketDetail, TicketStatus } from '../../../src/core/types';
import { useAttachments } from '../composables/attachments';
import { useDictation } from '../composables/dictation';
import { useDraft } from '../composables/drafts';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { wakeAgent } from '../composables/wake';
import { addEntry, handleRequest, updateTicket } from '../lib/api';
import { commentEntry, type WrittenComment } from '../lib/entry';
import { artifactNames } from '../ticket/media';
import { sessionToWake } from '../ticket/sessions';
import AttachButton from './AttachButton.vue';
import DictateButton from './DictateButton.vue';
import PendingFiles from './PendingFiles.vue';
import WakeRing from './WakeRing.vue';

// Writes a user comment (markdown, pasted or dropped files), then optionally moves the ticket to
// `then`: answering a question or sending work back both reopen it as todo for an agent.
// With `handles`, it ends a request of the agent instead, with the comment. With `refuseLabel` too, the request
// is of a call auto mode refused: sending allows it, a second button refuses, with words or not.
// The `actions` slot replaces the hint and the send button by buttons of the caller, which get `take`, the
// comment being written, to post with what they do, `written`, whether there is one, and `wakes`, the session
// words sent from here wake up. The `extra` one adds some before the send button.
// With `agentOf`, what is sent reaches the agent of the ticket even when none listens on it anymore: an answer,
// a send back or a request handled wakes the session that worked on it last, its button ringed. A plain comment
// gets a second button for that, it may as well be a note that waits. A note above the buttons says no agent
// listens: the one place that tells it, under every composer. On a ticket in review or closed,
// that button also takes it back to doing, like Continue in review. Images pasted are numbered after the images
// of that ticket.
const props = defineProps<{
  ticketId: string;
  submitLabel: string;
  placeholder: string;
  then?: TicketStatus;
  handles?: number; // id of the request sending handles
  refuseLabel?: string;
  agentOf?: Pick<TicketDetail, 'status' | 'sessions' | 'events'>; // the ticket, to wake its agent when none listens
  requireText?: boolean;
  autofocus?: boolean;
  rows?: number;
  compact?: boolean; // one line until focused, for lists of composers
}>();
const emit = defineEmits<{ done: [] }>();

const REOPENABLE: ReadonlySet<TicketStatus> = new Set(['review', 'done', 'dropped']);

// One line each: the ring and the tooltip of a button tell the rest.
const NOTE_WAKES = 'No agent listening: a ringed button wakes it up.';
const NOTE_TERMINAL = 'No agent listening: its session runs in a terminal, tell it there.';
const NOTE_WAITS = 'No agent listening: this waits until one claims the ticket.';

const text = useDraft(() => props.ticketId, [props.submitLabel, props.handles].filter(Boolean).join(' '));
const attachments = useAttachments(() => artifactNames(props.agentOf?.events ?? []));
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

// Words the agent waits for, or that hand the ticket back to it: not a comment that may be a mere note.
const answers = computed(() => props.then !== undefined || props.handles !== undefined);
const toWake = computed(() => (props.agentOf ? sessionToWake(props.agentOf) : null));
const sendWakes = computed(() => (answers.value ? toWake.value : null));
const reopens = computed(() => props.agentOf !== undefined && REOPENABLE.has(props.agentOf.status));
// A session in a terminal is never woken up: the owner sits in front of it. That note stands out in amber, as the
// terminal button of an agent that asks something there: it is where to go.
const wakeNote = computed(() => {
  if (!props.agentOf || props.agentOf.sessions.some((session) => session.listening)) return null;
  if (toWake.value) return NOTE_WAKES;
  return props.agentOf.sessions.some(runsInTerminal) ? NOTE_TERMINAL : NOTE_WAITS;
});
const wakeHint = computed(() => (reopens.value ? 'Sends it, and moves the ticket back to Doing.' : null));

const written = computed(() => text.value.trim() !== '' || (!props.requireText && files.value.length > 0));
// A verdict on a call auto mode refused goes without words. Anything else the agent waits for needs some.
const canSend = computed(() => !sending.value && (written.value || props.refuseLabel !== undefined));

onMounted(() => {
  if (props.autofocus) field.value?.focus();
});

// `wake`: the session to wake, and whether the ticket goes back to doing, are read before sending: the ticket
// changes under them. `verdict`: on the call auto mode refused, when the request is of one.
async function send(
  wake = answers.value,
  verdict: RequestVerdict | null = props.refuseLabel ? 'allowed' : null,
): Promise<void> {
  if (!canSend.value) return;
  const session = wake ? toWake.value : null;
  const then = props.then ?? (session && reopens.value ? 'doing' : undefined);
  sending.value = true;
  const attached = files.value;
  const comment = written.value ? commentEntry(text.value, attached) : null;
  const posted = await attempt(async () => {
    if (props.handles !== undefined) await handleRequest(props.handles, comment, attached, verdict);
    else if (comment) await addEntry(props.ticketId, comment, attached);
    if (then) await updateTicket(props.ticketId, { status: then });
    return true;
  });
  sending.value = false;
  if (!posted) return;
  empty();
  requestRefresh();
  emit('done');
  if (session) void wakeAgent(session);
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
    @submit.prevent="send()"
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
      @keydown.meta.enter.prevent="send()"
      @keydown.ctrl.enter.prevent="send()"
    />

    <PendingFiles :items="pending" class="pending" @remove="attachments.remove" />

    <p v-if="wakeNote" v-show="expanded" :class="['wake-note', { terminal: wakeNote === NOTE_TERMINAL }]">
      <SquareTerminal v-if="wakeNote === NOTE_TERMINAL" />{{ wakeNote }}
    </p>

    <div v-show="expanded" class="bar">
      <span class="tools">
        <AttachButton @pick="attachments.add" />
        <DictateButton :dictation="dictation" />
      </span>
      <slot name="actions" :take="take" :can-send="canSend" :written="written" :wakes="sendWakes">
        <span class="hint">Markdown. Paste or drop images.</span>
        <slot name="extra" />
        <WakeRing v-if="toWake && !answers" :wakes="toWake" :hint="wakeHint">
          <button type="button" class="btn btn-sm" :disabled="!canSend" @click="send(true)">
            {{ submitLabel }} &amp; wake agent
          </button>
        </WakeRing>
        <WakeRing v-if="refuseLabel" :wakes="sendWakes">
          <button type="button" class="btn btn-sm" :disabled="!canSend" @click="send(undefined, 'refused')">
            {{ refuseLabel }}
          </button>
        </WakeRing>
        <WakeRing :wakes="sendWakes">
          <button type="submit" class="btn btn-sm btn-primary" :disabled="!canSend">
            {{ submitLabel }}
            <kbd class="on-primary">⌘↵</kbd>
          </button>
        </WakeRing>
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

.tools {
  display: flex;
  gap: 4px;
}

.hint {
  flex: 1;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.wake-note {
  padding: 4px 10px 0;
  text-align: right;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.wake-note.terminal {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 5px;
  color: var(--amber);
  font-weight: 500;
}

.wake-note svg {
  flex: none;
  width: 13px;
  height: 13px;
}

.on-primary {
  border-color: color-mix(in srgb, var(--on-ink) 30%, transparent);
  background: transparent;
  color: color-mix(in srgb, var(--on-ink) 70%, transparent);
}
</style>
