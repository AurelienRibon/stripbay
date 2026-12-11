<script setup lang="ts">
import { ArrowUpRight, ChevronDown, History } from 'lucide-vue-next';
import { computed, nextTick, ref } from 'vue';
import { useRouter } from 'vue-router';
import { requestHeadline } from '../../../src/core/request-rules';
import type { Artifact } from '../../../src/core/types';
import AppDot from '../components/AppDot.vue';
import ClampedBlock from '../components/ClampedBlock.vue';
import EntryComposer from '../components/EntryComposer.vue';
import MarkdownView from '../components/MarkdownView.vue';
import PriorityIcon from '../components/PriorityIcon.vue';
import RaisedHand from '../components/RaisedHand.vue';
import RelTime from '../components/RelTime.vue';
import ReviewActions from '../components/ReviewActions.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { appsByKey } from '../composables/apps';
import { injectNonBreakingSpaces } from '../lib/format';
import type { Tone } from '../lib/meta';
import { awaitingLocalMerge, awaitingMerge } from '../lib/prs';
import ArtifactThumb from '../ticket/ArtifactThumb.vue';
import DeniedCall from '../ticket/DeniedCall.vue';
import { foldAway, glide, unfold } from '../ticket/fold';
import MergeStatus from '../ticket/MergeStatus.vue';
import RequestHeadline from '../ticket/RequestHeadline.vue';
import RequestReply from '../ticket/RequestReply.vue';
import CallContext from './CallContext.vue';
import { backstory, callKey, callKind, pivotOf, waitingSince, type Call, type CallKind } from './calls';
import { isOpen, keepOpen, toggleCall } from './state';

// A call for the owner, as a row of the list: whose app it is, the ticket, what waits and since when. Unfolded,
// it holds what he needs to act without opening the ticket: the agent's question and an answer box, or the
// summary, its evidence and the review buttons, or the approved pull requests Stripbay could not merge, or a
// request of the agent and the way to end it. Unfolded by the owner, its text box takes the focus, the page left
// where it was. The color is the app's: the kind of call is a glyph and a word.
// Three columns: whose it is and why, what it is about, then which ticket and since when. The title, what is
// asked and the text under them share one edge. Unfolded, the last column stacks the ways out under the button
// that unfolded the row: how the ticket got there, on demand, and the ticket itself.
// `first`: it is at the top of the list.
const props = defineProps<{ call: Call; first: boolean }>();

const router = useRouter();
const ticket = computed(() => props.call.ticket);
const app = computed(() => appsByKey.value.get(ticket.value.app));
const kind = computed(() => callKind(props.call));
const mode = computed(() => MODES[kind.value]);
const pivot = computed(() => pivotOf(props.call));
const unmerged = computed(() => awaitingMerge(ticket.value, app.value));
const localUnmerged = computed(() => awaitingLocalMerge(ticket.value, app.value));
const key = computed(() => callKey(props.call));
const open = computed(() => isOpen(key.value, props.first));
// What the row says of the call under its title: one line folded, whole open, where the agent's own headline
// takes its place, with its links.
const ask = computed(() => {
  if (pivot.value) return requestHeadline(pivot.value);
  return unmerged.value.length ? 'Its pull request could not be merged' : 'Its branch could not be merged';
});
const hasContext = computed(() => backstory(props.call).length > 0 || Boolean(ticket.value.body));
const contextShown = ref(false);
const body = ref<HTMLElement>();
const lines = ref<HTMLElement>();

async function toggle(): Promise<void> {
  const heights = lineHeights();
  toggleCall(key.value, props.first);
  await nextTick();
  glideLines(heights);
  if (!open.value) return;
  body.value?.querySelector('textarea')?.focus({ preventScroll: true });
}

// A row the owner works in stays open when another call takes the top of the list.
function stay(): void {
  if (open.value) keepOpen(key.value);
}

function openArtifact(artifact: Artifact): void {
  if (artifact.kind === 'link' || artifact.kind === 'file') window.open(artifact.url, '_blank', 'noopener');
  else {
    const param = artifact.kind === 'html' ? 'report' : 'media';
    void router.push({ path: `/t/${ticket.value.id}`, query: { [param]: String(artifact.id) } });
  }
}

// The title and the ask, the lines of the middle column, change height with the row: open, the title wraps and the
// ask shows whole. From the height each had, they glide to their new one with the body, so the ask and what is
// under it slide rather than jump.
function glideLines(before: number[]): void {
  [...(lines.value?.children ?? [])].forEach((line, i) => glide(line, before[i] ?? 0, !open.value));
}

function lineHeights(): number[] {
  return [...(lines.value?.children ?? [])].map((line) => line.getBoundingClientRect().height);
}
</script>

<script lang="ts">
// Why the ticket is here.
const MODES: Record<CallKind, { label: string; tone: Tone }> = {
  question: { label: 'Question', tone: 'amber' },
  request: { label: 'Request', tone: 'amber' },
  review: { label: 'Review', tone: 'violet' },
  unmerged: { label: 'Not merged', tone: 'red' },
};

// The text of a call shows this many lines, the rest on a button: a long summary does not push the list away.
const BODY_LINES = 12;
</script>

<template>
  <article :class="['call', { open }]" :style="{ '--app': app?.color }">
    <header class="head">
      <div class="column">
        <span class="app">
          <AppDot v-if="app" :color="app.color" :size="8" />
          <span class="truncate">{{ app?.name ?? ticket.app }}</span>
        </span>
        <span :class="['kind', `tone-${mode.tone}`]">
          <RaisedHand v-if="kind === 'request'" class="hand" />
          <StatusIcon v-else :status="ticket.status" :size="13" />
          {{ mode.label }}
        </span>
      </div>

      <div ref="lines" class="column">
        <span class="subject">
          <span class="title">{{ injectNonBreakingSpaces(ticket.title) }}</span>
          <PriorityIcon v-if="ticket.priority === 'urgent'" priority="urgent" />
        </span>
        <p v-if="open && pivot" class="ask"><RequestHeadline :request="pivot" links /></p>
        <p v-else :class="['ask', { truncate: !open }]">{{ injectNonBreakingSpaces(ask) }}</p>
      </div>

      <div class="column side">
        <span class="when">
          <RouterLink :to="`/t/${ticket.id}`" class="id callsign">{{ ticket.id }}</RouterLink>
          <RelTime :at="waitingSince(call)" />
        </span>
        <button
          type="button"
          class="toggle"
          data-nav
          :aria-expanded="open"
          :aria-label="`${mode.label} on ${ticket.id}: ${ticket.title}`"
          @click="toggle"
        >
          <ChevronDown aria-hidden="true" />
        </button>
        <template v-if="open">
          <button
            v-if="hasContext"
            type="button"
            class="action"
            :aria-expanded="contextShown"
            @focus="stay"
            @click="contextShown = !contextShown"
          >
            {{ contextShown ? 'Hide context' : 'Show context' }}
            <History aria-hidden="true" />
          </button>
          <RouterLink :to="`/t/${ticket.id}`" class="action" @focus="stay">
            Open ticket
            <ArrowUpRight aria-hidden="true" />
          </RouterLink>
        </template>
      </div>
    </header>

    <Transition :css="false" @enter="unfold" @leave="foldAway">
      <div v-if="open" ref="body" class="body" @focusin="stay">
        <Transition :css="false" @enter="unfold" @leave="foldAway">
          <CallContext v-if="contextShown" :call="call" />
        </Transition>

        <MergeStatus v-if="kind === 'unmerged'" :ticket-id="ticket.id" :prs="unmerged" :local-merge="localUnmerged" />
        <template v-else-if="pivot">
          <DeniedCall v-if="pivot.denied" :request="pivot" />
          <ClampedBlock v-else-if="pivot.body" :lines="BODY_LINES" class="text">
            <MarkdownView :source="pivot.body" :ticket-id="ticket.id" small />
          </ClampedBlock>
          <div v-if="pivot.artifacts.length" class="thumbs">
            <ArtifactThumb
              v-for="artifact in pivot.artifacts"
              :key="artifact.id"
              :artifact="artifact"
              :height="64"
              @open="openArtifact"
            />
          </div>
        </template>

        <RequestReply v-if="call.request" :ticket="ticket" :request="call.request" />
        <EntryComposer
          v-else-if="kind === 'question'"
          :ticket-id="ticket.id"
          submit-label="Answer"
          placeholder="Your answer. The ticket goes back to todo for an agent."
          then="todo"
          require-text
          :rows="2"
          :agent-of="ticket"
        />
        <ReviewActions v-else-if="kind === 'review'" :ticket="ticket" />
      </div>
    </Transition>
  </article>
</template>

<style scoped>
.call {
  --gutter: 112px;
  --gap: var(--s3);
  --line-gap: 3px;
  position: relative;
  padding: 11px var(--s4) 12px var(--s5);
}

.call + .call {
  border-top: 1px solid var(--line);
}

/* The app's color, down the edge of the row. */
.call::before {
  content: '';
  position: absolute;
  top: 10px;
  bottom: 10px;
  left: 0;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: var(--app, var(--line-strong));
}

.call:not(.open):hover,
.call:not(.open):has(.toggle:focus-visible) {
  background: color-mix(in srgb, var(--ink) 3%, transparent);
}

/* Folded or open, each column stacks its own lines from the top, the first one line of the title tall (1lh: the
   columns keep the font of the row). Their second lines start on one edge, unfolding the row moves none of them,
   and a title on two lines pushes only what is under it. */
.head {
  position: relative;
  display: grid;
  grid-template-columns: var(--gutter) minmax(0, 1fr) auto;
  column-gap: var(--gap);
  align-items: start;
}

.column {
  display: grid;
  grid-template-rows: minmax(1lh, auto);
  align-content: start;
  align-items: center;
  row-gap: var(--line-gap);
  min-width: 0;
}

/* As tall as the line of the title, with no padding of its own to make it taller. */
.app {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  max-width: 100%;
  justify-self: start;
  align-self: stretch;
  padding: 0 8px 0 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--app, var(--ink)) 13%, transparent);
  color: var(--ink);
  font-size: var(--text-sm);
  font-weight: 600;
}

.kind {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding-left: 7px;
  color: var(--tone);
  font-size: var(--text-sm);
  font-weight: 500;
}

.hand {
  width: 13px;
  height: 13px;
}

.subject {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.title {
  min-width: 0;
  overflow: hidden;
  font-weight: 600;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* Unfolded, the title and the ask are read whole, at the size they had. */
.open .title {
  white-space: normal;
  text-wrap: pretty;
}

/* On the first line of a title that wraps. */
.subject .priority-icon {
  flex: none;
  align-self: flex-start;
  margin-top: 4px;
}

.ask {
  min-width: 0;
  margin: 0;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

/* Its links are followed: above the button. */
.open .ask {
  position: relative;
  z-index: 1;
  color: var(--ink);
  text-wrap: pretty;
}

/* Which ticket and since when, then the ways out of the row: their words end on one edge, their glyphs stack
   under the fold button. */
.side {
  grid-template-columns: auto 20px;
  column-gap: 8px;
  justify-items: end;
  color: var(--ink-3);
}

.when {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: var(--text-sm);
}

.id {
  position: relative;
  z-index: 1;
  font-weight: 500;
}

.id:hover {
  color: var(--ink);
  text-decoration: underline;
  text-underline-offset: 3px;
}

/* The whole head folds and unfolds the row: the button stretches over it, under the links. */
.toggle {
  display: grid;
  place-items: center;
  align-self: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-xs);
  background: none;
  color: var(--ink-4);
  cursor: pointer;
}

.toggle::after {
  content: '';
  position: absolute;
  inset: -11px calc(-1 * var(--s4)) -12px calc(-1 * var(--s5));
}

.toggle:focus-visible {
  outline: none;
}

.toggle svg {
  width: 16px;
  height: 16px;
  transition: rotate 200ms var(--ease-out);
}

.call:hover .toggle,
.toggle:focus-visible {
  color: var(--ink-2);
}

.open .toggle svg {
  rotate: 180deg;
}

/* A way out of the row, across the side on columns like its own: its word, then its glyph under the button. */
.action {
  position: relative;
  z-index: 1;
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: auto 20px;
  column-gap: 8px;
  align-items: center;
  margin: -1px 0 -1px -8px;
  padding: 1px 0 1px 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--ink-3);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
}

.action:hover,
.action[aria-expanded='true'] {
  background: color-mix(in srgb, var(--ink) 6%, transparent);
  color: var(--ink);
}

.action svg {
  justify-self: center;
  width: 14px;
  height: 14px;
}

/* Under a rule: the head says what is asked, the body is what there is to read and to do about it. */
.body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 10px 0 4px calc(var(--gutter) + var(--gap));
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.text {
  color: var(--ink-2);
}

.thumbs {
  display: flex;
  gap: 8px;
  overflow-x: auto;
}

@media (max-width: 760px) {
  .call {
    --gutter: 96px;
  }

  .body {
    margin-left: 0;
  }

  /* An open row gives its title the whole width: whose it is and the side share the line above it. */
  .open .head {
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: var(--s2);
  }

  .open .column:nth-child(2) {
    grid-area: 2 / 1 / auto / -1;
  }
}
</style>
