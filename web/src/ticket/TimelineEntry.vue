<script setup lang="ts">
import { Check, CheckCheck, LoaderCircle, User } from 'lucide-vue-next';
import { computed } from 'vue';
import { eventRef } from '../../../src/core/event-refs';
import { isOpenRequest } from '../../../src/core/request-rules';
import type { Artifact, Author, EventKind, TicketEvent, TicketSession } from '../../../src/core/types';
import { growIn, shrinkOut } from '../app/motion';
import ClaudeMark from '../components/ClaudeMark.vue';
import MarkdownView from '../components/MarkdownView.vue';
import RelTime from '../components/RelTime.vue';
import { vTooltip } from '../composables/tooltip';
import { entryMarkdown } from '../lib/entry';
import { KIND_META } from '../lib/meta';
import ArtifactList from './ArtifactList.vue';
import AsideThread from './AsideThread.vue';
import DeniedCall from './DeniedCall.vue';
import RequestHeadline from './RequestHeadline.vue';
import { sessionLabel, type Delivery } from './sessions';
import SystemLine from './SystemLine.vue';

// One journal entry on the timeline spine. Kinds differ by marker, color and weight; the user's comments read as
// messages, system events as one muted line. What calls for the owner is framed: the question or summary the ticket
// waits on (`awaited`), a request still open. Once he answered it, the panel goes but its colors stay, marker, label and
// spine, so he finds it again down the story, and a request says who ended it.
// `delivery` names the agent sessions the owner's words reached, or are on their way to, for a receipt under them. The
// receipt stays under each of his words: its spinner turns into a check in place once they are passed on.
// A side question of the owner carries its answer, framed as a comment of the agent is, then its `followUps` and
// theirs (AsideThread), and names the session whose copy gives them (`asked`, absent once the ticket lost it).
// The default slot closes the entry's content: the review actions under the summary being reviewed, the answer
// box under the question waiting for one, the reply to a request.
const props = defineProps<{
  event: TicketEvent;
  awaited?: boolean;
  delivery?: Delivery;
  asked?: TicketSession;
  followUps?: TicketEvent[];
}>();
const emit = defineEmits<{ media: [artifact: Artifact]; report: [artifact: Artifact] }>();

const meta = computed(() => KIND_META[props.event.kind]);
const calling = computed(() => isOpenRequest(props.event));
const framed = computed(() => props.awaited || calling.value);
const call = computed(() => CALLS.has(props.event.kind));
const handledBy = computed(() => (props.event.handled ? HANDLERS[props.event.handled.by] : null));
// The owner's verdict on a call auto mode refused, when he gave one.
const ending = computed(() => {
  const allowed = props.event.denied?.allowed ?? null;
  if (allowed === null) return 'Handled';
  return allowed ? 'Allowed' : 'Refused';
});
const byUser = computed(() => props.event.author === 'user');
const author = computed(() => {
  if (props.event.aside) return `You, to a copy of ${props.asked ? sessionLabel(props.asked) : 'the agent'}`;
  return byUser.value ? 'You' : 'Agent';
});
// A comment's marker says who wrote it rather than what it is: the owner, or Claude.
const markerIcon = computed(() => {
  if (props.event.kind !== 'comment') return meta.value.icon;
  return byUser.value ? User : ClaudeMark;
});
const receipt = computed(() => new Intl.ListFormat('en').format(props.delivery?.to.map(sessionLabel) ?? []));
</script>

<script lang="ts">
// Who ended a request, as the owner reads it. Stripbay never does.
const HANDLERS: Record<Author, string> = { user: 'you', agent: 'the agent', stripbay: 'Stripbay' };
// The kinds by which the agent turns to the owner.
const CALLS = new Set<EventKind>(['question', 'summary', 'request']);
</script>

<template>
  <SystemLine v-if="event.kind === 'system'" :id="eventRef(event.id)" :event="event" />
  <li
    v-else
    :id="eventRef(event.id)"
    :class="['entry', `kind-${event.kind}`, `tone-${meta.tone}`, { 'by-agent': !byUser, framed, call }]"
  >
    <span class="marker" aria-hidden="true"><component :is="markerIcon" /></span>
    <div class="content">
      <header class="head">
        <span class="kind">{{ meta.label }}</span>
        <span class="author">{{ author }}</span>
        <RelTime :at="event.createdAt" class="time" />
        <span v-if="calling" class="state">Open</span>
        <span v-else-if="handledBy" class="state handled"><Check />{{ ending }} by {{ handledBy }}</span>
      </header>
      <AsideThread
        v-if="event.aside"
        :event="event"
        :aside="event.aside"
        :follow-ups="followUps ?? []"
        :asked="asked"
      />
      <MarkdownView
        v-else-if="event.kind === 'comment'"
        :source="entryMarkdown(event)"
        :ticket-id="event.ticketId"
        small
        class="comment"
      />
      <template v-else>
        <h3 class="title"><RequestHeadline :request="event" links /></h3>
        <DeniedCall v-if="event.denied" :request="event" :folded="event.handled !== null" class="body" />
        <MarkdownView v-else-if="event.body" :source="event.body" :ticket-id="event.ticketId" small class="body" />
      </template>
      <ArtifactList
        v-if="event.artifacts.length"
        :artifacts="event.artifacts"
        class="artifacts"
        @media="emit('media', $event)"
        @report="emit('report', $event)"
      />
      <slot />
      <Transition :css="false" @enter="growIn" @leave="shrinkOut">
        <p
          v-if="delivery"
          class="receipt"
          v-tooltip="
            delivery.pending
              ? 'Its stripbay claim is passing it on to the agent'
              : 'Its stripbay claim passed it on: the agent has it'
          "
        >
          <span class="mark" aria-hidden="true">
            <Transition name="tick" type="transition">
              <LoaderCircle v-if="delivery.pending" class="spinner" />
              <CheckCheck v-else />
            </Transition>
          </span>
          {{ delivery.pending ? 'Delivering' : 'Delivered' }} to <strong>{{ receipt }}</strong>
        </p>
      </Transition>
    </div>
  </li>
</template>

<style scoped>
.entry {
  position: relative;
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr);
  gap: 14px;
  padding-bottom: var(--s6);
}

/* The spine, from under this marker to the next entry. */
.entry::before {
  content: '';
  position: absolute;
  top: 30px;
  bottom: 2px;
  left: 12.5px;
  width: 1px;
  background: var(--line);
}

/* A call to the owner draws its stretch of the spine in its color, answered or not. */
.call::before {
  left: 12px;
  width: 2px;
  background: color-mix(in srgb, var(--tone) 45%, transparent);
}

.marker {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--tone-soft);
  color: var(--tone);
  box-shadow: 0 0 0 4px var(--canvas);
}

.marker svg {
  width: 14px;
  height: 14px;
  stroke-width: 2.2;
}

/* One width for the whole entry, title, body and artifacts alike: the measure for a step, the frame around it for a
   comment or the answer to a side question, the column for the question and the summary. */
.content {
  min-width: 0;
  max-width: var(--measure);
  padding-top: 3px;
}

.kind-comment .content,
.kind-aside .content {
  max-width: var(--frame-width);
}

.head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: var(--text-sm);
  color: var(--ink-3);
}

.kind {
  color: var(--tone);
  font-weight: 600;
}

.title {
  margin-top: 3px;
  font-size: var(--text-lg);
  font-weight: 600;
  line-height: 1.4;
  text-wrap: pretty;
}

/* Rendered markdown caps itself at the measure: here the entry sets the width, for the text and the comment's frame. */
.body,
.comment {
  max-width: none;
}

.body {
  margin-top: 4px;
  color: var(--ink-2);
}

.artifacts {
  margin-top: var(--s3);
}

.comment {
  margin-top: 6px;
  padding: 10px var(--frame-inset);
  border-radius: 4px var(--radius-md) var(--radius-md) var(--radius-md);
  background: var(--surface);
  border: 1px solid var(--line);
}

.kind-comment .author {
  color: var(--ink);
  font-weight: 600;
}

.kind-comment .kind {
  display: none;
}

.kind-comment .marker {
  background: var(--ink);
  color: var(--on-ink);
}

.kind-comment.by-agent .marker {
  background: var(--claude-soft);
  color: var(--claude);
}

/* A chat-like receipt: the agent's claim picked the words up. Its gap above is padding: it grows in with it. */
.receipt {
  display: flex;
  align-items: center;
  gap: 5px;
  padding-top: 6px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

/* The spinner and the check share one cell: one turns into the other in place. */
.mark {
  display: grid;
  flex: none;
}

.receipt svg {
  grid-area: 1 / 1;
  width: 14px;
  height: 14px;
  color: var(--green);
  stroke-width: 2.2;
}

.receipt .spinner {
  color: var(--ink-3);
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.receipt strong {
  color: var(--ink-2);
  font-weight: 600;
}

.receipt.resizing {
  overflow: hidden;
}

.tick-enter-active {
  transition:
    opacity 220ms var(--ease-out),
    transform 220ms var(--ease-out);
}

.tick-leave-active {
  transition: opacity 160ms var(--ease-out);
}

.tick-enter-from {
  opacity: 0;
  transform: scale(0.5);
}

.tick-leave-to {
  opacity: 0;
}

/* What calls for the owner is a panel across the column: the question he is to answer, a request still open. Once
   answered, the panel melts into the timeline as the box under it folds away, its room gliding with it. */
.entry > .content {
  transition:
    margin-top 340ms var(--ease-out),
    padding 340ms var(--ease-out),
    border-color 340ms var(--ease-out),
    background-color 340ms var(--ease-out);
}

.framed .content {
  max-width: none;
  margin-top: -2px;
  padding: 10px var(--frame-inset) 12px;
  border: 1px solid var(--amber-line);
  border-radius: var(--radius-md);
  background: var(--amber-soft);
}

/* The summary is what the owner reads first: a violet panel while he reviews it, a larger title for good. */
.kind-summary.framed .content {
  padding: 14px var(--frame-inset) 16px;
  border-color: var(--violet-line);
  background: var(--violet-soft);
}

.kind-summary .title {
  font-size: var(--text-xl);
  letter-spacing: -0.005em;
}

.kind-summary.framed .body {
  color: var(--ink);
}

.kind-question .title {
  color: var(--ink);
}

.kind-problem .title {
  color: var(--ink);
}

.state {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: auto;
  padding: 1px 8px;
  border-radius: 99px;
  background: var(--amber);
  color: var(--surface);
  font-size: var(--text-xs);
  font-weight: 600;
}

.state.handled {
  background: var(--green-soft);
  color: var(--green);
}

.state svg {
  width: 11px;
  height: 11px;
  stroke-width: 2.6;
}
</style>
