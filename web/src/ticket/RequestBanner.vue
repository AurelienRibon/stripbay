<script setup lang="ts">
import { computed } from 'vue';
import { eventRef } from '../../../src/core/event-refs';
import { isOpenRequest } from '../../../src/core/request-rules';
import type { Artifact, TicketDetail } from '../../../src/core/types';
import MarkdownView from '../components/MarkdownView.vue';
import RaisedHand from '../components/RaisedHand.vue';
import RelTime from '../components/RelTime.vue';
import ArtifactList from './ArtifactList.vue';
import DeniedCall from './DeniedCall.vue';
import InReplyTo from './InReplyTo.vue';
import { foldAway } from './fold';
import RequestHeadline from './RequestHeadline.vue';
import RequestReply from './RequestReply.vue';

// The requests of the agent still calling for the owner, at the top of the ticket whatever its status: each
// reads as in the timeline, under what the agent was asked, with the way to end it. Renders nothing when there is none: the last one handled,
// it folds away rather than vanishing.
const props = defineProps<{ ticket: TicketDetail }>();
const emit = defineEmits<{ media: [artifact: Artifact]; report: [artifact: Artifact] }>();

const requests = computed(() => props.ticket.events.filter(isOpenRequest));
</script>

<template>
  <Transition :css="false" @leave="foldAway">
    <div v-if="requests.length" class="requests">
      <section v-for="request in requests" :key="request.id" class="request tone-amber">
        <header class="head">
          <RaisedHand class="hand" />
          <span class="label">The agent needs you</span>
          <span class="still">and goes on with the rest</span>
          <RelTime :at="request.createdAt" class="time" />
        </header>
        <InReplyTo :ticket="ticket" :handover="request" />
        <a :href="`#${eventRef(request.id)}`" class="title"><RequestHeadline :request="request" /></a>
        <DeniedCall v-if="request.denied" :request="request" />
        <MarkdownView v-else-if="request.body" :source="request.body" :ticket-id="ticket.id" small class="body" />
        <ArtifactList
          v-if="request.artifacts.length"
          :artifacts="request.artifacts"
          @media="emit('media', $event)"
          @report="emit('report', $event)"
        />
        <RequestReply :ticket="ticket" :request="request" class="reply" />
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.requests {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

.request {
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

.hand {
  width: 15px;
  height: 15px;
  color: var(--tone);
}

.label {
  color: var(--tone);
  font-weight: 600;
}

.still,
.time {
  color: var(--ink-3);
}

.time {
  margin-left: auto;
}

.title {
  font-size: var(--text-lg);
  font-weight: 600;
  line-height: 1.4;
}

.title:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
  text-decoration-color: color-mix(in srgb, var(--tone) 50%, transparent);
}

/* As in the timeline, the request spans the column, text included. */
.body {
  max-width: none;
}

.reply {
  margin-top: 4px;
}
</style>
