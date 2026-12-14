<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import type { Artifact, TicketDetail } from '../../../src/core/types';
import ClampedBlock from '../components/ClampedBlock.vue';
import EntryComposer from '../components/EntryComposer.vue';
import MarkdownView from '../components/MarkdownView.vue';
import ReviewActions from '../components/ReviewActions.vue';
import { appsByKey } from '../composables/apps';
import { awaitingLocalMerge, awaitingMerge } from '../lib/prs';
import ArtifactThumb from '../ticket/ArtifactThumb.vue';
import DeniedCall from '../ticket/DeniedCall.vue';
import MergeStatus from '../ticket/MergeStatus.vue';
import RequestHeadline from '../ticket/RequestHeadline.vue';
import RequestReply from '../ticket/RequestReply.vue';
import { callKind } from './calls';
import StripContext from './StripContext.vue';
import { backstory, leadOf, type Strip } from './strips';

// What the sheet of a strip holds, so that the owner acts without opening the ticket. First what it leads with,
// in the words of who wrote it and with its evidence: the question, the request or the summary of a call, the
// last step of a ticket in progress, the summary of one closed. Then the way to act on it: an answer box, the
// review buttons, the way to end a request, the pull requests Stripbay could not merge, or a word for the agent
// at work. Then how the ticket got there. `ticket` is the whole ticket of the strip.
const props = defineProps<{ strip: Strip; ticket: TicketDetail }>();

const router = useRouter();
const call = computed(() => (props.strip.group === 'call' ? props.strip.call : null));
const kind = computed(() => (call.value ? callKind(call.value) : null));
const lead = computed(() => leadOf(props.strip, props.ticket));
const steps = computed(() => backstory(props.ticket, lead.value));
const app = computed(() => appsByKey.value.get(props.ticket.app));
const unmerged = computed(() => awaitingMerge(props.ticket, app.value));
// What it leads with when nobody wrote it, in the words of the ticket's banner.
const unwritten = computed(() => {
  if (kind.value === 'question') return 'Waiting for your answer';
  if (kind.value === 'review') return 'Ready for your review';
  if (kind.value === 'unmerged') return `Its ${unmerged.value.length ? 'pull request' : 'branch'} could not be merged`;
  if (props.strip.group === 'working') return 'Nothing logged yet';
  if (props.strip.group === 'done') return 'Closed with no summary';
  return props.ticket.waiting?.reason || 'Set aside with no reason given';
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
// The text a sheet leads with shows this many lines, the rest on a button: what there is to do stays in sight.
const LEAD_LINES = 16;
</script>

<template>
  <div class="body">
    <p class="lead">
      <template v-if="lead">
        <span v-if="lead.author === 'user'" class="you">You:</span>
        <RequestHeadline :request="lead" links />
      </template>
      <template v-else>{{ unwritten }}</template>
    </p>

    <MergeStatus
      v-if="kind === 'unmerged'"
      :ticket-id="ticket.id"
      :prs="unmerged"
      :local-merge="awaitingLocalMerge(ticket, app)"
    />
    <template v-else-if="lead">
      <DeniedCall v-if="lead.denied" :request="lead" />
      <ClampedBlock v-else-if="lead.body" :lines="LEAD_LINES" class="text">
        <MarkdownView :source="lead.body" :ticket-id="ticket.id" small />
      </ClampedBlock>
      <div v-if="lead.artifacts.length" class="thumbs">
        <ArtifactThumb
          v-for="artifact in lead.artifacts"
          :key="artifact.id"
          :artifact="artifact"
          :height="64"
          @open="openArtifact"
        />
      </div>
    </template>

    <RequestReply v-if="call?.request" :ticket="ticket" :request="call.request" />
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
    <EntryComposer
      v-else-if="strip.group === 'working'"
      :ticket-id="ticket.id"
      submit-label="Comment"
      placeholder="A word for the agent on this ticket."
      require-text
      :rows="2"
      :agent-of="ticket"
    />
  </div>

  <footer v-if="ticket.body || steps.length" class="foot">
    <StripContext :ticket="ticket" :steps="steps" />
  </footer>
</template>

<style scoped>
.body {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s4) var(--s5) var(--s5);
}

.lead {
  max-width: 68ch;
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 600;
  text-wrap: pretty;
}

.you {
  margin-right: 0.3em;
  color: var(--ink-3);
  font-weight: 500;
}

.text {
  color: var(--ink-2);
}

.thumbs {
  display: flex;
  gap: 8px;
  overflow-x: auto;
}

.foot {
  padding: var(--s4) var(--s5) var(--s5);
  border-top: 1px solid var(--line);
}
</style>
