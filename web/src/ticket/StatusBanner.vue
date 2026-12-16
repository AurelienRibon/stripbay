<script setup lang="ts">
import { Hourglass, Undo2 } from 'lucide-vue-next';
import { computed } from 'vue';
import { eventRef } from '../../../src/core/event-refs';
import type { Artifact, TicketDetail } from '../../../src/core/types';
import AnswerBox from '../components/AnswerBox.vue';
import MarkdownView from '../components/MarkdownView.vue';
import RelTime from '../components/RelTime.vue';
import ReviewActions from '../components/ReviewActions.vue';
import StatusIcon from '../components/StatusIcon.vue';
import WaitingField from '../components/WaitingField.vue';
import WaitingReason from '../components/WaitingReason.vue';
import { appsByKey } from '../composables/apps';
import { useLeaveTicket } from '../composables/leave';
import { vTooltip } from '../composables/tooltip';
import { useWaiting } from '../composables/waiting';
import { injectNonBreakingSpaces } from '../lib/format';
import { awaitingLocalMerge, awaitingMerge } from '../lib/prs';
import ArtifactList from './ArtifactList.vue';
import ConclusionBanner from './ConclusionBanner.vue';
import { awaitedEvent } from './awaitedEvent';
import { foldAway, unfold } from './fold';
import InReplyTo from './InReplyTo.vue';
import MergeStatus from './MergeStatus.vue';
import { progressOf } from './progress';
import ProgressBanner from './ProgressBanner.vue';

// What the owner has to know or do on this ticket, at the top: answer the question, review the work,
// see why an approved pull request is not merged yet, where the agent that has it in hand stands
// (ProgressBanner), or what it came to once done (ConclusionBanner). Renders nothing otherwise. One turns into the
// next: it folds away, the next unfolds.
// The question or summary reads here as in the timeline: title, body and artifacts, under what it answers when the
// agent was asked something since it last handed the ticket over.
// Approving or cancelling ends the visit: back to the list the owner came from, for the next ticket. Approval
// waits until the list is on screen, for the owner to see the ticket move.
// Answering or sending back keeps the owner on the ticket: the banner folds away rather than vanishing.
// Wait sets the ticket aside while it waits on someone else: the banner says what for, the work to review or the
// question still there for when it comes back, and Take back has it call for the owner again.
const props = defineProps<{ ticket: TicketDetail }>();
const emit = defineEmits<{ media: [artifact: Artifact]; report: [artifact: Artifact] }>();
const leave = useLeaveTicket();
const waiting = useWaiting(() => props.ticket);
const { asking, saving } = waiting;

const blocked = computed(() => props.ticket.status === 'blocked');
const progress = computed(() => progressOf(props.ticket));
const pivot = computed(() => awaitedEvent(props.ticket));
const merging = computed(() => awaitingMerge(props.ticket, appsByKey.value.get(props.ticket.app)));
const local = computed(() => awaitingLocalMerge(props.ticket, appsByKey.value.get(props.ticket.app)));
const blockers = computed(() =>
  [
    ...merging.value.map((pr) => ({ blocker: pr.mergeBlocker, fixingSince: pr.fixingSince })),
    ...(local.value ? [local.value] : []),
  ].filter((merge) => merge.blocker !== null),
);
const stuck = computed(() => blockers.value.some((merge) => merge.fixingSince === null));
const tone = computed(() => {
  if (props.ticket.waiting) return 'tone-teal';
  return blocked.value ? 'tone-amber' : 'tone-violet';
});
const label = computed(() => {
  if (props.ticket.waiting) return 'Waiting on others';
  return blocked.value ? 'Waiting for your answer' : 'Ready for your review';
});
const merge = computed(() => {
  if (stuck.value) return { label: 'Approved, not merged', tone: 'tone-red' };
  if (blockers.value.length) return { label: 'Approved, an agent is fixing the merge', tone: 'tone-amber' };
  return { label: 'Approved, merge in progress', tone: 'tone-violet' };
});
</script>

<template>
  <Transition :css="false" mode="out-in" @enter="unfold" @leave="foldAway">
    <section v-if="merging.length || local" :class="['banner', merge.tone]">
      <header class="head">
        <StatusIcon :status="ticket.status" />
        <span class="label">{{ merge.label }}</span>
      </header>
      <MergeStatus :ticket-id="ticket.id" :prs="merging" :local-merge="local" />
      <p v-if="stuck" class="note">
        The agent of this ticket is told, resumed first if it stopped listening. Stripbay merges the
        {{ merging.length ? 'pull request' : 'branch' }} once it is fixed.
      </p>
    </section>

    <section v-else-if="blocked || ticket.status === 'review'" :class="['banner', tone]">
      <header class="head">
        <StatusIcon :status="ticket.status" />
        <span class="label">{{ label }}</span>
        <RelTime v-if="ticket.waiting" :at="ticket.waiting.since" class="time" />
        <RelTime v-else-if="pivot" :at="pivot.createdAt" class="time" />
        <button
          v-if="ticket.waiting"
          type="button"
          class="btn btn-sm aside"
          v-tooltip="'It calls for you again'"
          @click="waiting.takeBack"
        >
          <Undo2 />Take back
        </button>
        <button
          v-else-if="!asking"
          type="button"
          class="btn btn-sm aside"
          v-tooltip="'Set it aside: it waits on someone else'"
          @click="waiting.ask"
        >
          <Hourglass />Wait
        </button>
      </header>
      <WaitingField
        v-if="asking"
        :reason="ticket.waiting?.reason ?? ''"
        :busy="saving"
        @save="waiting.wait"
        @cancel="waiting.cancel"
      />
      <WaitingReason v-else-if="ticket.waiting" :reason="ticket.waiting.reason" class="reason" @edit="waiting.ask" />

      <template v-if="pivot">
        <InReplyTo :ticket="ticket" :handover="pivot" />
        <p v-if="blocked" class="title">{{ injectNonBreakingSpaces(pivot.title) }}</p>
        <a v-else :href="`#${eventRef(pivot.id)}`" class="title link">{{ injectNonBreakingSpaces(pivot.title) }}</a>
        <MarkdownView v-if="pivot.body" :source="pivot.body" :ticket-id="ticket.id" small class="body" />
        <ArtifactList
          v-if="pivot.artifacts.length"
          :artifacts="pivot.artifacts"
          class="artifacts"
          @media="emit('media', $event)"
          @report="emit('report', $event)"
        />
      </template>
      <AnswerBox v-if="blocked" :ticket="ticket" class="composer" />
      <ReviewActions v-else :ticket="ticket" :leave="leave" class="actions" />
    </section>

    <ProgressBanner v-else-if="progress" :ticket="ticket" :progress="progress" />

    <ConclusionBanner v-else-if="ticket.status === 'done'" :ticket="ticket" />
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

.aside {
  margin-left: auto;
}

.time + .aside {
  margin-left: 4px;
}

/* What it waits for, a line under the header, and the work to review or the question below, set apart. */
.reason {
  align-self: start;
  margin-bottom: 6px;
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
