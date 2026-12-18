<script setup lang="ts">
import { computed, ref } from 'vue';
import { useHeightGlide } from '../app/motion';
import ClaudeMark from '../components/ClaudeMark.vue';
import { useOverlay } from '../composables/overlay';
import { terminal } from '../composables/terminal';
import { vTooltip } from '../composables/tooltip';
import { useAgentTicker } from './agentTicker';
import { foldAway, unfold } from './fold';
import OpenTerminal from './OpenTerminal.vue';
import { terminalBlocker } from './session-actions';
import TickerLines from './TickerLines.vue';

// What the agent at work on the ticket does now, at the bottom of the timeline: the step it runs, under the three
// before it fading out, since the last message above. A click anywhere on it opens the conversation of the agent.
// Stopped on a prompt of its terminal, it says so right above the comment box, which it does not hear until the
// prompt is answered, with the button that opens its terminal when Stripbay can.
// It unfolds and folds away, and glides to its height as its lines come: at the end of the page, followed, it never
// pushes the page by a jump.
const { session, lines } = useAgentTicker();
const ticker = ref<HTMLElement>();
useHeightGlide(
  () => ticker.value,
  () => lines.value.length,
);

const conversation = useOverlay('conversation');
const openConversation = () => {
  if (session.value) conversation.open(session.value.sessionId);
};
const tone = computed(() => lines.value.at(-1)?.tone);
const asking = computed(() => (tone.value === 'waiting' ? session.value : null));
const terminalBlocked = computed(() => (asking.value ? terminalBlocker(asking.value, terminal.data.value) : null));
</script>

<template>
  <Transition :css="false" @enter="unfold" @leave="foldAway">
    <li
      v-if="lines.length"
      ref="ticker"
      :class="['ticker', tone, { asks: asking }]"
      tabindex="0"
      v-tooltip="'Open the conversation of the agent'"
      @click="openConversation"
      @keydown.enter.self.prevent="openConversation"
      @keydown.space.self.prevent="openConversation"
    >
      <span class="mark" aria-hidden="true"><ClaudeMark /></span>
      <TickerLines :lines="lines" />
    </li>
  </Transition>
  <Transition :css="false" @enter="unfold" @leave="foldAway">
    <li v-if="asking" class="answer-row">
      <div class="callout">
        <p>It asks you in its terminal, and hears no comment until you answer there.</p>
        <OpenTerminal
          v-if="terminalBlocked === null"
          :session="asking"
          :app="terminal.data.value?.chosen ?? null"
          :blocked="null"
          answer
        />
      </div>
    </li>
  </Transition>
</template>

<style scoped>
.ticker,
.answer-row {
  position: relative;
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr);
  gap: 14px;
  padding-bottom: var(--s4);
}

.ticker {
  cursor: pointer;
}

/* Clipped while it glides to its height. */
.ticker.resizing {
  overflow: clip;
}

/* The callout under it reads as part of its last line. */
.ticker.asks {
  padding-bottom: 6px;
}

.ticker:focus-visible {
  border-radius: var(--radius-sm);
}

.ticker::before,
.answer-row::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 12.5px;
  width: 1px;
  background: var(--line);
}

/* Sits by the last line, where the agent is now. */
.mark {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  align-self: end;
  height: 22px;
  background: var(--canvas);
  color: var(--claude);
}

.mark svg {
  width: 14px;
  height: 14px;
}

.working .mark svg {
  animation: breathe 2.4s ease-in-out infinite;
}

.idle .mark {
  color: var(--ink-4);
}

.callout {
  grid-column: 2;
  justify-self: start;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  padding: 8px 10px;
  border: 1px solid var(--amber-line);
  border-radius: var(--radius-sm);
  background: var(--amber-soft);
  color: var(--ink-2);
  font-size: var(--text-sm);
}

@keyframes breathe {
  50% {
    opacity: 0.55;
    transform: rotate(45deg) scale(0.85);
  }
}
</style>
