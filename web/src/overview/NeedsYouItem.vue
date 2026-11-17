<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { requestHeadline } from '../../../src/core/request-rules';
import type { Artifact, TicketDetail, TicketEvent } from '../../../src/core/types';
import AppDot from '../components/AppDot.vue';
import EntryComposer from '../components/EntryComposer.vue';
import MarkdownView from '../components/MarkdownView.vue';
import PrBadge from '../components/PrBadge.vue';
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
import MergeStatus from '../ticket/MergeStatus.vue';
import RequestReply from '../ticket/RequestReply.vue';
import { callKind, type CallKind } from './calls';

// A ticket waiting on the owner, with what he needs to act without opening it: the agent's question
// and an answer box, or the summary, its evidence and the review buttons, or the approved pull
// requests Docket could not merge. With `request`, a request of its agent and the way to end it instead,
// whatever the status of the ticket.
const props = defineProps<{ ticket: TicketDetail; request?: TicketEvent }>();

const router = useRouter();
const app = computed(() => appsByKey.value.get(props.ticket.app));
const unmerged = computed(() => awaitingMerge(props.ticket, app.value));
const kind = computed(() => callKind({ ticket: props.ticket, request: props.request ?? null }));
const mode = computed(() => MODES[kind.value]);
const pivot = computed(() => {
  if (props.request) return props.request;
  const pivotKind = kind.value === 'question' ? 'question' : 'summary';
  return props.ticket.events.findLast((event) => event.kind === pivotKind) ?? null;
});

function openArtifact(artifact: Artifact): void {
  if (artifact.kind === 'link' || artifact.kind === 'file') window.open(artifact.url, '_blank', 'noopener');
  else {
    const param = artifact.kind === 'html' ? 'report' : 'media';
    void router.push({ path: `/t/${props.ticket.id}`, query: { [param]: String(artifact.id) } });
  }
}
</script>

<script lang="ts">
// Why the ticket is here.
const MODES: Record<CallKind, { label: string; tone: Tone }> = {
  question: { label: 'Question', tone: 'amber' },
  request: { label: 'Request', tone: 'amber' },
  review: { label: 'Ready for review', tone: 'violet' },
  unmerged: { label: 'Approved, not merged', tone: 'red' },
};
</script>

<template>
  <article :class="['item', `tone-${mode.tone}`]">
    <header class="meta">
      <span class="status">
        <RaisedHand v-if="kind === 'request'" class="hand" />
        <StatusIcon v-else :status="ticket.status" />
        {{ mode.label }}
      </span>
      <span v-if="app" class="app"><AppDot :color="app.color" :size="7" />{{ app.name }}</span>
      <span class="id num">{{ ticket.id }}</span>
      <PrBadge v-if="kind === 'review'" :prs="ticket.prs" />
      <RelTime :at="(kind === 'unmerged' ? null : pivot?.createdAt) ?? ticket.updatedAt" class="time" />
    </header>

    <RouterLink :to="`/t/${ticket.id}`" class="title" data-nav>{{ injectNonBreakingSpaces(ticket.title) }}</RouterLink>

    <div v-if="kind === 'unmerged'" class="pivot">
      <MergeStatus :ticket-id="ticket.id" :prs="unmerged" />
    </div>
    <div v-else-if="pivot" class="pivot">
      <p class="pivot-title">{{ injectNonBreakingSpaces(requestHeadline(pivot)) }}</p>
      <DeniedCall v-if="pivot.denied" :request="pivot" />
      <MarkdownView v-else-if="pivot.body" :source="pivot.body" :ticket-id="ticket.id" small class="pivot-body" />
      <div v-if="pivot.artifacts.length" class="thumbs">
        <ArtifactThumb
          v-for="artifact in pivot.artifacts"
          :key="artifact.id"
          :artifact="artifact"
          :height="64"
          @open="openArtifact"
        />
      </div>
    </div>

    <RequestReply v-if="request" :ticket="ticket" :request="request" />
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
  </article>
</template>

<style scoped>
.item {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: var(--s4) var(--s5) var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.meta {
  display: flex;
  align-items: center;
  gap: 14px;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--tone);
  font-weight: 600;
}

.hand {
  width: 14px;
  height: 14px;
}

.app {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 500;
  color: var(--ink-2);
}

.id {
  font-weight: 500;
}

.time {
  margin-left: auto;
}

.title {
  font-size: var(--text-xl);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.005em;
  text-wrap: pretty;
}

.title:hover {
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  text-decoration-color: var(--line-strong);
}

.pivot {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 14px 12px;
  border-radius: var(--radius-sm);
  background: var(--tone-soft);
}

.pivot-title {
  font-weight: 600;
  color: var(--ink);
  line-height: 1.4;
}

.pivot-body {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
  color: var(--ink-2);
}

.thumbs {
  display: flex;
  gap: 8px;
  margin-top: 4px;
  overflow-x: auto;
}
</style>
