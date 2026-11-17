<script setup lang="ts">
import { computed } from 'vue';
import type { Artifact, TicketDetail } from '../../../src/core/types';
import EntryComposer from '../components/EntryComposer.vue';
import MarkdownView from '../components/MarkdownView.vue';
import RelTime from '../components/RelTime.vue';
import ReviewActions from '../components/ReviewActions.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { appsByKey } from '../composables/apps';
import { useLeaveTicket } from '../composables/leave';
import { injectNonBreakingSpaces } from '../lib/format';
import { awaitingMerge } from '../lib/prs';
import ArtifactList from './ArtifactList.vue';
import { foldAway } from './fold';
import MergeStatus from './MergeStatus.vue';
import { scrollToPageEnd } from './page-end';

// What the owner has to know or do on this ticket, at the top: answer the question, review the work,
// or see why an approved pull request is not merged yet. Renders nothing otherwise.
// The question or summary reads here as in the timeline: title, body and artifacts.
// Approving or cancelling ends the visit: back to the list the owner came from, for the next ticket. Approval
// waits until the list is on screen, for the owner to see the ticket move.
// Answering or sending back keeps the owner on the ticket: the banner folds away, then the page goes down to
// what follows. A banner that goes for any other reason folds away too, without moving the page.
const props = defineProps<{ ticket: TicketDetail }>();
const emit = defineEmits<{ media: [artifact: Artifact]; report: [artifact: Artifact] }>();
const leave = useLeaveTicket();
let followUp = false;

const blocked = computed(() => props.ticket.status === 'blocked');
const pivot = computed(
  () => props.ticket.events.findLast((event) => event.kind === (blocked.value ? 'question' : 'summary')) ?? null,
);
const merging = computed(() => awaitingMerge(props.ticket, appsByKey.value.get(props.ticket.app)));
const blockers = computed(() => merging.value.filter((pr) => pr.mergeBlocker !== null));
const stuck = computed(() => blockers.value.some((pr) => pr.fixingSince === null));
const merge = computed(() => {
  if (stuck.value) return { label: 'Approved, not merged', tone: 'tone-red' };
  if (blockers.value.length) return { label: 'Approved, an agent is fixing the merge', tone: 'tone-amber' };
  return { label: 'Approved, merge in progress', tone: 'tone-violet' };
});

function onGone(): void {
  if (followUp) scrollToPageEnd();
  followUp = false;
}
</script>

<template>
  <Transition :css="false" mode="out-in" @leave="foldAway" @after-leave="onGone">
    <section v-if="merging.length" :class="['banner', merge.tone]">
      <header class="head">
        <StatusIcon :status="ticket.status" />
        <span class="label">{{ merge.label }}</span>
      </header>
      <MergeStatus :ticket-id="ticket.id" :prs="merging" />
      <p v-if="stuck" class="note">
        The agent of this ticket is told, resumed first if it stopped listening. Docket merges the pull request once it
        is fixed and pushed.
      </p>
    </section>

    <section
      v-else-if="blocked || ticket.status === 'review'"
      :class="['banner', blocked ? 'tone-amber' : 'tone-violet']"
    >
      <header class="head">
        <StatusIcon :status="ticket.status" />
        <span class="label">{{ blocked ? 'Waiting for your answer' : 'Ready for your review' }}</span>
        <RelTime v-if="pivot" :at="pivot.createdAt" class="time" />
      </header>

      <template v-if="pivot">
        <p v-if="blocked" class="title">{{ injectNonBreakingSpaces(pivot.title) }}</p>
        <a v-else :href="`#e-${pivot.id}`" class="title link">{{ injectNonBreakingSpaces(pivot.title) }}</a>
        <MarkdownView v-if="pivot.body" :source="pivot.body" :ticket-id="ticket.id" small class="body" />
        <ArtifactList
          v-if="pivot.artifacts.length"
          :artifacts="pivot.artifacts"
          class="artifacts"
          @media="emit('media', $event)"
          @report="emit('report', $event)"
        />
      </template>
      <EntryComposer
        v-if="blocked"
        :ticket-id="ticket.id"
        submit-label="Answer"
        placeholder="Your answer. The ticket goes back to todo so an agent can pick it up."
        then="todo"
        require-text
        :rows="2"
        class="composer"
        @done="followUp = true"
      />
      <ReviewActions v-else :ticket="ticket" :leave="leave" class="actions" @sent-back="followUp = true" />
    </section>
  </Transition>
</template>

<style scoped>
.banner {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px var(--frame-inset) 16px;
  border: 1px solid color-mix(in srgb, var(--tone) 22%, transparent);
  border-radius: var(--radius-md);
  background: var(--tone-soft);
}

.head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--text-sm);
}

.label {
  color: var(--tone);
  font-weight: 600;
}

.time {
  margin-left: auto;
  color: var(--ink-3);
}

.title {
  font-size: var(--text-lg);
  font-weight: 600;
  line-height: 1.4;
}

/* As in the timeline, the question or the summary spans the column, text included. */
.body {
  max-width: none;
}

.link:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
  text-decoration-color: color-mix(in srgb, var(--tone) 50%, transparent);
}

.note {
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.artifacts,
.composer {
  margin-top: 4px;
}

.actions {
  margin-top: -2px;
}
</style>
