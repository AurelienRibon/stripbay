<script setup lang="ts">
import { History, Minus, SquarePen } from 'lucide-vue-next';
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import ClaudeMark from '../components/ClaudeMark.vue';
import { chat } from '../composables/chat';
import { KEYS, keyTip } from '../composables/keyTip';
import { overlayOpen } from '../composables/shortcuts';
import { vTooltip } from '../composables/tooltip';
import ChatAgentChip from './ChatAgentChip.vue';
import ChatComposer from './ChatComposer.vue';
import ChatConversations from './ChatConversations.vue';
import ChatLog from './ChatLog.vue';
import ChatWelcome from './ChatWelcome.vue';
import { usePageSelection, useSeenView } from './view';

// The chat with an agent that is no ticket's, in a corner of every page: a button, then a panel that stays open
// from page to page and never takes the page from the owner. The agent is told what he looks at, so "this ticket"
// means the one on screen. One conversation at a time, started over whenever he wants: the ones before wait in a
// list, to pick up again.
const CLOSE_TIP = keyTip([{ keys: [KEYS.esc], action: 'Close the chat, the conversation stays' }]);

const route = useRoute();
const panel = ref<HTMLElement>();
const composer = ref<InstanceType<typeof ChatComposer>>();
const log = ref<InstanceType<typeof ChatLog>>();

const seen = useSeenView();
const selection = usePageSelection(panel);
const { open, unread, busy, entries, error, agent, enabled } = chat;

const started = computed(() => entries.value.length > 0 || error.value !== null);
const browsing = ref(false); // the list of the conversations takes the place of the one shown

// What the panel offers to go back to is read again each time it shows it.
watch(
  () => open.value && (browsing.value || !started.value),
  (offered) => {
    if (offered) void chat.loadConversations();
  },
  { immediate: true },
);

// ?chat=1 opens it, as the other overlays: handy for a screenshot.
watch(
  () => route.query.chat,
  (asked) => {
    if (asked !== undefined && enabled.value) chat.show();
  },
);
watch(enabled, (on) => {
  if (on && route.query.chat !== undefined) chat.show();
});

// Opens the panel, or goes back to it: either way the owner is about to type.
async function ask(): Promise<void> {
  if (!enabled.value) return;
  if (!open.value) chat.show();
  await nextTick();
  composer.value?.focus();
}

// The focus it held goes back to the page, where the keys of its shortcuts work again: not to the button, which
// would wear the ring of the keyboard after an Esc.
function close(): void {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && panel.value?.contains(focused)) focused.blur();
  chat.hide();
}

// Esc from the page closes the panel before it leaves the page. Says whether it was open.
function dismiss(): boolean {
  if (!enabled.value || !open.value) return false;
  close();
  return true;
}

async function startOver(): Promise<void> {
  browsing.value = false;
  await chat.startOver();
  composer.value?.focus();
}

// The conversation shown needs no picking up: the list just gives it back its place.
async function resume(sessionId: string): Promise<void> {
  if (sessionId === chat.sessionId.value || (await chat.resume(sessionId))) browsing.value = false;
  await nextTick();
  composer.value?.focus();
}

function onSent(): void {
  browsing.value = false;
  log.value?.follow();
}

// Esc closes the panel from inside it, unless something took the key first (a dictation) or closes on it (the
// card of the model, a completion).
function onEscape(event: KeyboardEvent): void {
  if (event.defaultPrevented || overlayOpen()) return;
  event.preventDefault();
  close();
}

defineExpose({ ask, dismiss });
</script>

<template>
  <div v-if="enabled" class="dock">
    <Transition name="panel">
      <section
        v-if="open"
        ref="panel"
        class="panel"
        role="complementary"
        aria-label="Chat with an agent"
        @keydown.esc="onEscape"
      >
        <header class="bar">
          <ClaudeMark class="mark" />
          <h2 class="title">Agent</h2>
          <ChatAgentChip v-if="agent" :agent="agent" @pick="chat.setAgent" />
          <span class="space" />
          <button
            type="button"
            :class="['btn btn-sm btn-ghost btn-icon', { on: browsing }]"
            aria-label="Conversations"
            :aria-pressed="browsing"
            v-tooltip="browsing ? 'Back to the conversation' : 'Conversations: pick one up again'"
            @click="browsing = !browsing"
          >
            <History />
          </button>
          <button
            type="button"
            class="btn btn-sm btn-ghost btn-icon"
            aria-label="New conversation"
            v-tooltip="'New conversation: this one waits in the list'"
            :disabled="!started && !busy"
            @click="startOver"
          >
            <SquarePen />
          </button>
          <button
            type="button"
            class="btn btn-sm btn-ghost btn-icon"
            aria-label="Close the chat"
            v-tooltip="CLOSE_TIP"
            @click="close"
          >
            <Minus />
          </button>
        </header>

        <ChatConversations v-if="browsing" @resume="resume" />
        <ChatLog v-else-if="started" ref="log" :entries="entries" :busy="busy" :error="error" />
        <ChatWelcome v-else :seen="seen" @resume="resume" @browse="browsing = true" />

        <ChatComposer
          ref="composer"
          :seen="seen"
          :selection="selection"
          @sent="onSent"
          @drop-selection="selection = ''"
        />
      </section>
    </Transition>

    <Transition name="launcher">
      <button
        v-if="!open"
        type="button"
        :class="['launcher', { busy }]"
        aria-label="Chat with an agent"
        v-tooltip:left="busy ? 'The agent is working' : unread ? 'The agent answered' : 'Chat with an agent (A)'"
        @click="ask"
      >
        <ClaudeMark />
        <span v-if="unread && !busy" class="unread" />
      </button>
    </Transition>
  </div>
</template>

<style scoped>
.dock {
  position: fixed;
  right: var(--s5);
  bottom: var(--s5);
  z-index: 9;
}

.launcher {
  position: relative;
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  border: 1px solid var(--line-strong);
  border-radius: 50%;
  background: var(--surface);
  box-shadow: var(--shadow-md);
  color: var(--claude);
  cursor: pointer;
  transition:
    box-shadow 150ms var(--ease-out),
    translate 150ms var(--ease-out);
}

.launcher:hover {
  box-shadow: var(--shadow-lg);
  translate: 0 -1px;
}

.launcher svg {
  width: 28px;
  height: 28px;
}

/* While the agent works, an arc runs around the button and the spark turns. */
.launcher.busy::before {
  content: '';
  position: absolute;
  inset: -3px;
  border-radius: 50%;
  background: conic-gradient(transparent 30%, var(--claude));
  mask: radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2.5px));
  animation: spin 1.2s linear infinite;
}

.launcher.busy svg {
  animation: spin 6s linear infinite;
}

/* An answer to read: a dot that pulses as the live dots of the agents do. */
.unread {
  position: absolute;
  top: 0;
  right: 0;
  width: 16px;
  height: 16px;
  border: 2.5px solid var(--surface);
  border-radius: 50%;
  background: var(--accent);
  animation: ping 1.8s var(--ease-out) infinite;
}

/* It opens from the button it replaces. */
.panel {
  position: absolute;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  width: 420px;
  max-width: calc(100vw - 2 * var(--s5));
  height: min(660px, calc(100vh - 2 * var(--s5)));
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-lg);
  background: var(--surface);
  box-shadow: var(--shadow-lg);
  transform-origin: 100% 100%;
}

.panel-enter-active,
.panel-leave-active {
  transition:
    opacity 180ms var(--ease-out),
    scale 180ms var(--ease-out);
}

.panel-enter-from,
.panel-leave-to {
  opacity: 0;
  scale: 0.94;
}

.launcher-enter-active {
  transition: opacity 180ms var(--ease-out) 60ms;
}

/* Gone at once: the panel opens over it. */
.launcher-leave-active {
  transition: none;
}

.launcher-enter-from,
.launcher-leave-to {
  opacity: 0;
}

.bar {
  display: flex;
  align-items: center;
  gap: var(--s2);
  padding: var(--s2) var(--s2) var(--s2) var(--s4);
  border-bottom: 1px solid var(--line);
}

.mark {
  width: 15px;
  height: 15px;
  color: var(--claude);
}

.title {
  font-size: var(--text-md);
  font-weight: 600;
}

.space {
  flex: 1;
}

.on {
  background: color-mix(in srgb, var(--ink) 8%, transparent);
  color: var(--ink);
}

@keyframes spin {
  to {
    rotate: 1turn;
  }
}

/* A halo out of the white edge of the dot, which stays crisp. */
@keyframes ping {
  from {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 55%, transparent);
  }
  to {
    box-shadow: 0 0 0 10px transparent;
  }
}

@media (prefers-reduced-motion: reduce) {
  .launcher.busy::before,
  .launcher.busy svg,
  .unread {
    animation: none;
  }

  .panel-enter-active,
  .panel-leave-active,
  .launcher-enter-active {
    transition: none;
  }
}

/* A phone gives it the whole screen. */
@media (max-width: 560px) {
  .panel {
    position: fixed;
    inset: 0;
    width: auto;
    max-width: none;
    height: auto;
    border: 0;
    border-radius: 0;
  }
}
</style>
