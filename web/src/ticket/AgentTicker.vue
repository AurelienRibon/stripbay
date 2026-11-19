<script setup lang="ts">
import { computed } from 'vue';
import ClaudeMark from '../components/ClaudeMark.vue';
import { useOverlay } from '../composables/overlay';
import { vTooltip } from '../composables/tooltip';
import { useAgentTicker } from './agentTicker';
import TickerLines from './TickerLines.vue';

// What the agent at work on the ticket does now, at the bottom of the timeline: the step it runs, under the three
// before it fading out, since the last message above. A click anywhere on it opens the conversation of the agent.
const { session, lines } = useAgentTicker();

const conversation = useOverlay('conversation');
const openConversation = () => {
  if (session.value) conversation.open(session.value.sessionId);
};
const tone = computed(() => lines.value.at(-1)?.tone);
</script>

<template>
  <li
    v-if="lines.length"
    :class="['ticker', tone]"
    tabindex="0"
    v-tooltip="'Open the conversation of the agent'"
    @click="openConversation"
    @keydown.enter.self.prevent="openConversation"
    @keydown.space.self.prevent="openConversation"
  >
    <span class="mark" aria-hidden="true"><ClaudeMark /></span>
    <TickerLines :lines="lines" />
  </li>
</template>

<style scoped>
.ticker {
  position: relative;
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr);
  gap: 14px;
  padding-bottom: var(--s4);
  cursor: pointer;
}

.ticker:focus-visible {
  border-radius: var(--radius-sm);
}

.ticker::before {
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

@keyframes breathe {
  50% {
    opacity: 0.55;
    transform: rotate(45deg) scale(0.85);
  }
}
</style>
