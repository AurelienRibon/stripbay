<script setup lang="ts">
import { ArrowUpRight, ChevronDown, History } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { requestHeadline } from '../../../src/core/request-rules';
import type { Artifact } from '../../../src/core/types';
import AppDot from '../components/AppDot.vue';
import ClampedBlock from '../components/ClampedBlock.vue';
import EntryComposer from '../components/EntryComposer.vue';
import MarkdownView from '../components/MarkdownView.vue';
import PrBadge from '../components/PrBadge.vue';
import PriorityIcon from '../components/PriorityIcon.vue';
import RaisedHand from '../components/RaisedHand.vue';
import RelTime from '../components/RelTime.vue';
import ReviewActions from '../components/ReviewActions.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { appsByKey } from '../composables/apps';
import { injectNonBreakingSpaces } from '../lib/format';
import type { Tone } from '../lib/meta';
import { awaitingMerge } from '../lib/prs';
import ArtifactThumb from '../ticket/ArtifactThumb.vue';
import DeniedCall from '../ticket/DeniedCall.vue';
import { foldAway, unfold } from '../ticket/fold';
import MergeStatus from '../ticket/MergeStatus.vue';
import RequestHeadline from '../ticket/RequestHeadline.vue';
import RequestReply from '../ticket/RequestReply.vue';
import CallContext from './CallContext.vue';
import { backstory, callKey, callKind, pivotOf, waitingSince, type Call, type CallKind } from './calls';
import { isOpen, keepOpen, toggleCall } from './state';

// A call for the owner, as a row of the list: whose app it is, the ticket, what waits and since when. Unfolded,
// it holds what he needs to act without opening the ticket: the agent's question and an answer box, or the
// summary, its evidence and the review buttons, or the approved pull requests Docket could not merge, or a
// request of the agent and the way to end it. The color is the app's: the kind of call is a glyph and a word.
// How the ticket got there unfolds on a button of its own, under the one that unfolded the row.
// `first`: it is at the top of the list.
const props = defineProps<{ call: Call; first: boolean }>();

const router = useRouter();
const ticket = computed(() => props.call.ticket);
const app = computed(() => appsByKey.value.get(ticket.value.app));
const kind = computed(() => callKind(props.call));
const mode = computed(() => MODES[kind.value]);
const pivot = computed(() => pivotOf(props.call));
const unmerged = computed(() => awaitingMerge(ticket.value, app.value));
const key = computed(() => callKey(props.call));
const open = computed(() => isOpen(key.value, props.first));
// What the folded row says of the call, in one line.
const ask = computed(() => (pivot.value ? requestHeadline(pivot.value) : 'Its pull request could not be merged'));
const steps = computed(() => backstory(props.call).length);
const contextShown = ref(false);

function openArtifact(artifact: Artifact): void {
  if (artifact.kind === 'link' || artifact.kind === 'file') window.open(artifact.url, '_blank', 'noopener');
  else {
    const param = artifact.kind === 'html' ? 'report' : 'media';
    void router.push({ path: `/t/${ticket.value.id}`, query: { [param]: String(artifact.id) } });
  }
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
      <span class="app">
        <AppDot v-if="app" :color="app.color" :size="8" />
        <span class="truncate">{{ app?.name ?? ticket.app }}</span>
      </span>
      <span class="ticket">
        <RouterLink :to="`/t/${ticket.id}`" class="id num">{{ ticket.id }}</RouterLink>
        <PriorityIcon v-if="ticket.priority === 'urgent'" priority="urgent" />
        <span class="title">{{ injectNonBreakingSpaces(ticket.title) }}</span>
      </span>
      <span class="side">
        <PrBadge v-if="kind === 'review'" :prs="ticket.prs" class="pr" />
        <RelTime :at="waitingSince(call)" class="time" />
        <button
          type="button"
          class="toggle"
          data-nav
          :aria-expanded="open"
          :aria-label="`${mode.label} on ${ticket.id}: ${ticket.title}`"
          @click="toggleCall(key, first)"
        >
          <ChevronDown aria-hidden="true" />
        </button>
      </span>

      <span :class="['kind', `tone-${mode.tone}`]">
        <RaisedHand v-if="kind === 'request'" class="hand" />
        <StatusIcon v-else :status="ticket.status" :size="13" />
        {{ mode.label }}
      </span>
      <div class="second">
        <p v-if="open && pivot" class="ask"><RequestHeadline :request="pivot" links /></p>
        <p v-else-if="!open" class="ask truncate">{{ injectNonBreakingSpaces(ask) }}</p>
        <span v-if="open" class="actions" @focusin="keepOpen(key)">
          <button
            v-if="steps || ticket.body"
            type="button"
            class="btn btn-sm btn-ghost context-toggle"
            :aria-expanded="contextShown"
            @click="contextShown = !contextShown"
          >
            <History />
            Context
            <span v-if="steps" class="num steps">{{ steps }}</span>
          </button>
          <RouterLink :to="`/t/${ticket.id}`" class="btn btn-sm btn-ghost">
            Open ticket
            <ArrowUpRight />
          </RouterLink>
        </span>
      </div>
    </header>

    <Transition :css="false" @enter="unfold" @leave="foldAway">
      <div v-if="open" class="body" @focusin="keepOpen(key)">
        <Transition :css="false" @enter="unfold" @leave="foldAway">
          <CallContext v-if="contextShown" :call="call" />
        </Transition>

        <MergeStatus v-if="kind === 'unmerged'" :ticket-id="ticket.id" :prs="unmerged" />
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
          compact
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

.head {
  position: relative;
  display: grid;
  grid-template-columns: var(--gutter) minmax(0, 1fr) auto;
  gap: 3px var(--gap);
  align-items: baseline;
}

.app {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  max-width: 100%;
  justify-self: start;
  padding: 1px 8px 1px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--app, var(--ink)) 13%, transparent);
  color: var(--ink);
  font-size: var(--text-sm);
  font-weight: 600;
}

.ticket {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}

.id {
  position: relative;
  z-index: 1;
  flex: none;
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
}

.id:hover {
  color: var(--ink);
  text-decoration: underline;
  text-underline-offset: 3px;
}

/* On the first line of a title that wraps. */
.ticket .priority-icon {
  flex: none;
  align-self: flex-start;
  margin-top: 4px;
}

.title {
  min-width: 0;
  overflow: hidden;
  font-weight: 600;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.open .title {
  font-size: var(--text-lg);
  white-space: normal;
  text-wrap: pretty;
}

.side {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.pr {
  position: relative;
  z-index: 1;
}

/* The whole head folds and unfolds the row: the button stretches over it, under the links. */
.toggle {
  display: grid;
  place-items: center;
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

/* Under the title, which keeps the whole width: what is asked, then the actions of an open row. */
.second {
  grid-column: 2 / -1;
  display: flex;
  align-items: baseline;
  gap: var(--s4);
  min-width: 0;
}

.ask {
  flex: 1;
  min-width: 0;
  margin: 0;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

/* Unfolded, the ask is read, and its links are followed: above the button. */
.open .ask {
  position: relative;
  z-index: 1;
  color: var(--ink);
  font-size: var(--text-md);
  font-weight: 600;
  line-height: 1.45;
  text-wrap: pretty;
}

.body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 8px 0 4px calc(var(--gutter) + var(--gap));
}

.text {
  color: var(--ink-2);
}

.thumbs {
  display: flex;
  gap: 8px;
  overflow-x: auto;
}

/* Right under the button that unfolded the row, where the pointer already is: their right edge is its own,
   and they add no height to the line. */
.actions {
  position: relative;
  z-index: 1;
  display: inline-flex;
  flex: none;
  gap: 2px;
  margin: -3px -6px -3px auto;
}

.actions .btn {
  color: var(--ink-3);
  font-weight: 500;
}

.actions .btn:hover,
.context-toggle[aria-expanded='true'] {
  color: var(--ink);
}

.steps {
  padding: 0 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ink) 8%, transparent);
  font-size: var(--text-xs);
}

@media (max-width: 760px) {
  .call {
    --gutter: 96px;
    --gap: var(--s3);
  }

  .body {
    margin-left: 0;
  }

  /* An open row gives its title the whole width: the app and the side share the line above it. */
  .open .side {
    grid-area: 1 / 2 / auto / -1;
    justify-self: end;
  }

  .open .kind {
    grid-area: 2 / 1;
  }

  .open .ticket {
    grid-area: 2 / 2 / auto / -1;
  }

  /* No room beside what is asked: the actions take the line above it, on the edge of the button. */
  .open .second {
    grid-area: 3 / 2 / auto / -1;
    flex-direction: column-reverse;
    align-items: stretch;
    gap: 4px;
  }
}
</style>
