<script setup lang="ts">
import {
  Bell,
  Bot,
  CirclePause,
  Ear,
  FileText,
  Globe,
  Lightbulb,
  Pencil,
  Search,
  SquareTerminal,
  TriangleAlert,
  Wrench,
} from 'lucide-vue-next';
import { computed, onUnmounted, ref, type Component } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import ClaudeMark from '../components/ClaudeMark.vue';
import { useOverlay } from '../composables/overlay';
import { useResource } from '../composables/resource';
import { vTooltip } from '../composables/tooltip';
import { fetchSessionActivity } from '../lib/api';
import { tickerLines, type TickerIcon } from '../lib/ticker';

// What the agent at work on the ticket does now, at the bottom of the timeline: the step it runs, under the three
// before it fading out, since the last message above. Read from its transcript every few seconds: the agent
// reports nothing for it. A click anywhere on it opens the conversation of the agent.
const props = defineProps<{ session: TicketSession; messageAt: string }>();

const POLL_MS = 2000;
const ICONS: Record<TickerIcon, Component> = {
  command: SquareTerminal,
  read: FileText,
  edit: Pencil,
  search: Search,
  web: Globe,
  agent: Bot,
  thought: Lightbulb,
  tool: Wrench,
  waiting: Bell,
  stalled: TriangleAlert,
  listening: Ear,
  idle: CirclePause,
};

const { data, reload } = useResource(
  () => fetchSessionActivity(props.session.ticketId, props.session.sessionId),
  () => props.session.sessionId,
);

const conversation = useOverlay('conversation');
const openConversation = () => conversation.open(props.session.sessionId);

const now = ref(Date.now());
// A tab in the background reads nothing: it catches up when shown again.
const poll = () => {
  if (!document.hidden) void reload();
};
const timers = [setInterval(() => (now.value = Date.now()), 1000), setInterval(poll, POLL_MS)];
onUnmounted(() => timers.forEach(clearInterval));

const lines = computed(() =>
  data.value ? tickerLines(data.value, props.session.listening, props.messageAt, now.value) : [],
);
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
    <TransitionGroup tag="ol" name="tick" class="lines" aria-label="What the agent does now">
      <li
        v-for="(line, index) in lines"
        :key="line.id"
        :class="['line', line.tone ?? 'past', `icon-${line.icon}`, { failed: line.failed }]"
        :style="{ '--age': lines.length - 1 - index }"
      >
        <span v-if="line.tone === 'working'" class="spinner" />
        <component :is="ICONS[line.icon]" v-else class="icon" />
        <span class="label truncate" v-tooltip="line.label">{{ line.label }}</span>
        <span class="time">{{ line.time }}</span>
      </li>
    </TransitionGroup>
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

.lines {
  position: relative;
  margin: 0;
  padding: 0;
  list-style: none;
}

.line {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 22px;
  font-size: var(--text-md);
  transition:
    opacity 400ms var(--ease-out),
    color 400ms var(--ease-out);
}

.label {
  font-weight: 600;
}

.time {
  flex: none;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.icon {
  flex: none;
  width: 14px;
  height: 14px;
}

/* The steps before, older ones fainter: the last of them at full strength. */
.past {
  min-height: 20px;
  color: var(--ink-3);
  font-size: var(--text-sm);
  opacity: calc(1 - (var(--age) - 1) * 0.2);
}

.past .label {
  font-weight: 400;
}

.past .icon {
  width: 12px;
  height: 12px;
}

.past .time {
  color: var(--ink-4);
}

.past.failed {
  color: var(--red);
}

.waiting {
  color: var(--amber);
}

.stalled {
  color: var(--red);
}

.idle .label {
  color: var(--ink-2);
  font-weight: 500;
}

.idle .icon {
  color: var(--ink-4);
}

.idle.icon-listening .icon {
  color: var(--green);
}

.spinner {
  flex: none;
  width: 12px;
  height: 12px;
  margin: 0 1px;
  border: 1.6px solid color-mix(in srgb, var(--claude) 25%, transparent);
  border-top-color: var(--claude);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

.tick-enter-from {
  opacity: 0;
  transform: translateY(8px);
}

.tick-leave-to {
  opacity: 0;
}

.tick-enter-active,
.tick-leave-active,
.tick-move {
  transition:
    opacity 400ms var(--ease-out),
    transform 400ms var(--ease-out);
}

/* The oldest line fades where it is while the others move up. */
.tick-leave-active {
  position: absolute;
  inset: 0 0 auto;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes breathe {
  50% {
    opacity: 0.55;
    transform: rotate(45deg) scale(0.85);
  }
}
</style>
