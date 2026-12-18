<script setup lang="ts">
import { MessagesSquare } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { useRoute, type RouteLocationRaw } from 'vue-router';
import { eventRef } from '../../../src/core/event-refs';
import { requestHeadline } from '../../../src/core/request-rules';
import type { TicketDetail, TicketEvent } from '../../../src/core/types';
import { useContentGlide } from '../app/motion';
import ClaudeMark from '../components/ClaudeMark.vue';
import RelTime from '../components/RelTime.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { useOverlay } from '../composables/overlay';
import { vTooltip } from '../composables/tooltip';
import { injectNonBreakingSpaces } from '../lib/format';
import { KIND_META } from '../lib/meta';
import { useAgentTicker } from './agentTicker';
import { agentState, threadWithWords, type Progress, type ThreadItem } from './progress';
import QuoteBubble from './QuoteBubble.vue';
import QuotedEvent from './QuotedEvent.vue';

// Where a ticket in the hands of an agent stands, at its top, for the owner who opens it and lost the thread: what
// he asked the agent, the last steps it journaled and the last words it wrote in its own conversation, where it says
// what it found and what it does next, as they came. No step of its tools: the ticker tells them, at the bottom of
// the timeline and in the card of the agent.
// A step leads to its entry of the timeline, the words of the agent to its conversation. The banner glides to its
// height as steps and words come.
const props = defineProps<{ ticket: TicketDetail; progress: Progress }>();

const { session, lines, said } = useAgentTicker();
const route = useRoute();
const conversation = useOverlay('conversation');

const state = computed(() => agentState(props.ticket, session.value, lines.value.at(-1)?.tone ?? null));
const thread = computed(() => threadWithWords(props.progress, said.value));

const banner = ref<HTMLElement>();
const content = ref<HTMLElement>();
useContentGlide(
  () => banner.value,
  () => content.value,
);

// On this page, whichever shows the ticket: the list keeps the ticket in its place.
function entryOf(event: TicketEvent): RouteLocationRaw {
  return { query: route.query, hash: `#${eventRef(event.id)}` };
}

// Newer words of the agent come as another item: the ones they replace leave.
function keyOf(item: ThreadItem): string | number {
  if (item.kind === 'said') return `said ${item.words.at}`;
  return item.kind === 'earlier' ? 'earlier' : item.event.id;
}

// What leaves the thread fades where it stands, out of the flow, while what came under it closes the gap.
function holdInPlace(el: Element): void {
  if (!(el instanceof HTMLElement)) return;
  Object.assign(el.style, { top: `${el.offsetTop}px`, left: `${el.offsetLeft}px`, width: `${el.offsetWidth}px` });
}
</script>

<script lang="ts">
const AGENT = { label: 'The agent', icon: ClaudeMark };
const LABELS = { doing: 'In progress', todo: 'To do' };
</script>

<template>
  <section ref="banner" class="banner tone-green">
    <div ref="content" class="content">
      <header class="head">
        <StatusIcon :status="ticket.status" />
        <span class="label">{{ LABELS[ticket.status === 'todo' ? 'todo' : 'doing'] }}</span>
        <span :class="['state', `tone-${state.tone}`]">{{ state.label }}</span>
      </header>

      <TransitionGroup tag="ol" name="item" class="thread" @before-leave="holdInPlace">
        <template v-for="item in thread" :key="keyOf(item)">
          <QuotedEvent v-if="item.kind === 'asked'" :event="item.event" class="asked" />
          <QuoteBubble
            v-else-if="item.kind === 'said'"
            tag="li"
            class="said"
            :source="item.words.text"
            :ticket-id="ticket.id"
            :who="AGENT"
            :at="item.words.at"
          >
            <button
              v-if="session"
              type="button"
              class="conversation"
              v-tooltip="'Open the conversation of the agent'"
              @click="conversation.open(session.sessionId)"
            >
              <MessagesSquare />in its conversation
            </button>
          </QuoteBubble>
          <li v-else-if="item.kind === 'earlier'" class="earlier">
            <RouterLink :to="entryOf(item.event)"
              >{{ item.count }} earlier {{ item.count === 1 ? 'step' : 'steps' }}</RouterLink
            >
          </li>
          <li v-else :class="`tone-${KIND_META[item.event.kind].tone}`">
            <RouterLink :to="entryOf(item.event)" class="step">
              <component :is="KIND_META[item.event.kind].icon" class="kind" />
              <span class="title">{{ injectNonBreakingSpaces(requestHeadline(item.event)) }}</span>
              <RelTime :at="item.event.createdAt" class="time" />
            </RouterLink>
          </li>
        </template>
      </TransitionGroup>
    </div>
  </section>
</template>

<style scoped>
.banner {
  padding: 14px var(--frame-inset) 16px;
  border: 1px solid color-mix(in srgb, var(--tone) 22%, transparent);
  border-radius: var(--radius-md);
  background: var(--tone-soft);
}

/* Clipped while it glides to its height. */
.banner.resizing {
  overflow: clip;
}

.content {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: var(--text-sm);
}

.head :deep(.status-icon) {
  align-self: center;
}

.label {
  color: var(--green);
  font-weight: 600;
}

.state {
  color: var(--tone);
  transition: color 300ms var(--ease-out);
}

.thread {
  position: relative;
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
}

/* Until something comes in, the gap above it would be all it shows. */
.thread:empty {
  display: none;
}

/* Words stand apart from the steps around them. */
.asked,
.said {
  margin: 4px 0 6px;
}

.step {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  gap: 8px;
  padding: 3px 0;
  line-height: 1.45;
}

.kind {
  width: 13px;
  height: 13px;
  margin-top: 3px;
  color: var(--tone);
}

.title {
  color: var(--ink);
  text-wrap: pretty;
}

.step:hover .title {
  text-decoration: underline;
  text-underline-offset: 3px;
  text-decoration-color: var(--line-strong);
}

.time {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

/* Under the icons of the steps it leads to. */
.earlier {
  padding: 3px 0 3px 22px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.earlier a {
  text-decoration: underline;
  text-decoration-color: var(--line-strong);
  text-underline-offset: 3px;
}

.earlier a:hover {
  color: var(--ink);
}

.conversation {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.conversation::before {
  content: '·';
  margin-right: 1px;
  color: var(--ink-4);
}

.conversation svg {
  width: 12px;
  height: 12px;
}

.conversation:hover {
  color: var(--ink);
}

/* An item comes in as the banner makes room for it. One that leaves fades where it is (holdInPlace), then the items
   under it close the gap, and newer words of the agent fade in once it is closed: nothing slides over another. */
.item-enter-from,
.item-leave-to {
  opacity: 0;
}

.item-enter-active,
.item-move {
  transition:
    opacity 300ms var(--ease-out),
    transform 300ms var(--ease-out);
}

.item-move {
  transition-delay: 150ms;
}

.item-leave-active {
  position: absolute;
  margin: 0;
  transition: opacity 150ms ease-out;
}

.said.item-enter-active {
  transition-delay: 300ms;
}
</style>
