<script setup lang="ts">
import { Minus, SquarePen } from 'lucide-vue-next';
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ChatPage } from '../../../src/core/types';
import ClaudeMark from '../components/ClaudeMark.vue';
import { chat } from '../composables/chat';
import { KEYS, keyTip } from '../composables/keyTip';
import { overlayOpen } from '../composables/shortcuts';
import { vTooltip } from '../composables/tooltip';
import ChatAgentChip from './ChatAgentChip.vue';
import ChatComposer from './ChatComposer.vue';
import ChatLog from './ChatLog.vue';
import { usePageSelection, useSeenView } from './view';

// The chat with an agent that is no ticket's, in a corner of every page: a button, then a panel that stays open
// from page to page and never takes the page from the owner. The agent is told what he looks at, so "this ticket"
// means the one on screen. One conversation, started over whenever he wants.
const CLOSE_TIP = keyTip([{ keys: [KEYS.esc], action: 'Close the chat, the conversation stays' }]);

const route = useRoute();
const panel = ref<HTMLElement>();
const composer = ref<InstanceType<typeof ChatComposer>>();
const log = ref<InstanceType<typeof ChatLog>>();
const launcher = ref<HTMLButtonElement>();

const seen = useSeenView();
const selection = usePageSelection(panel);
const { open, unread, busy, entries, error, agent, enabled } = chat;

// What a first message could be, from where the owner is.
const SUGGESTIONS: Record<ChatPage, string[]> = {
  ticket: ['Schedule this ticket', 'Sum up where it stands', 'What is left to do on it?'],
  app: ['What should I look at first?', 'What is blocked, and on what?'],
  overview: ['What needs me right now?', 'What happened since yesterday?'],
  agents: ['What are the agents doing right now?'],
  journal: ['Any problem I should know about?'],
  settings: ['What needs me right now?'],
};
const suggestions = computed(() => (seen.value ? SUGGESTIONS[seen.value.view.page] : []));
const started = computed(() => entries.value.length > 0 || error.value !== null);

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

async function close(): Promise<void> {
  chat.hide();
  await nextTick();
  launcher.value?.focus();
}

async function startOver(): Promise<void> {
  await chat.startOver();
  composer.value?.focus();
}

// Esc closes the panel from inside it, unless something took the key first (a dictation) or closes on it (the
// card of the model, a completion).
function onEscape(event: KeyboardEvent): void {
  if (event.defaultPrevented || overlayOpen()) return;
  event.preventDefault();
  void close();
}

defineExpose({ ask });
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
            class="btn btn-sm btn-ghost btn-icon"
            aria-label="New conversation"
            v-tooltip="'New conversation: the agent forgets this one'"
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

        <ChatLog v-if="started" ref="log" :entries="entries" :busy="busy" :error="error" />
        <div v-else class="welcome">
          <p class="lead">It sees the page you are on, and works Docket for you.</p>
          <p class="more">
            Schedule a ticket, add or sort a few, launch an agent, or ask where things stand. One conversation, that
            follows you from page to page.
          </p>
          <ul v-if="suggestions.length" class="suggestions">
            <li v-for="suggestion in suggestions" :key="suggestion">
              <button type="button" class="suggestion" @click="composer?.send(suggestion)">{{ suggestion }}</button>
            </li>
          </ul>
          <p class="key"><kbd>A</kbd> opens the chat from any page</p>
        </div>

        <ChatComposer
          ref="composer"
          :seen="seen"
          :selection="selection"
          @sent="log?.follow()"
          @drop-selection="selection = ''"
        />
      </section>
    </Transition>

    <Transition name="launcher">
      <button
        v-if="!open"
        ref="launcher"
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
  width: 44px;
  height: 44px;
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
  width: 20px;
  height: 20px;
}

.launcher.busy svg {
  animation: breathe 1.6s ease-in-out infinite;
}

.unread {
  position: absolute;
  top: 1px;
  right: 1px;
  width: 10px;
  height: 10px;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background: var(--accent);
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

.welcome {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: flex-end;
  gap: var(--s2);
  min-height: 0;
  padding: var(--s4);
  overflow-y: auto;
}

.lead {
  color: var(--ink);
  font-size: var(--text-lg);
  font-weight: 600;
  text-wrap: balance;
}

.more {
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.suggestions {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  margin: var(--s3) 0 0;
  padding: 0;
  list-style: none;
}

.suggestion {
  padding: 6px 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--ink-2);
  font-size: var(--text-sm);
  text-align: left;
  cursor: pointer;
  transition:
    border-color 150ms var(--ease-out),
    background-color 150ms var(--ease-out);
}

.suggestion:hover {
  border-color: var(--line-strong);
  background: var(--surface-2);
  color: var(--ink);
}

.key {
  margin-top: var(--s3);
  color: var(--ink-3);
  font-size: var(--text-xs);
}

@keyframes breathe {
  50% {
    opacity: 0.4;
  }
}

@media (prefers-reduced-motion: reduce) {
  .launcher.busy svg {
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
