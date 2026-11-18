<script setup lang="ts">
import { Check, CornerDownRight, GitMerge, type LucideIcon } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { isUnmerged } from '../../../src/core/pr-rules';
import type { TicketDetail, TicketSession } from '../../../src/core/types';
import { appsByKey } from '../composables/apps';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { vTooltip } from '../composables/tooltip';
import { wakeAgent } from '../composables/wake';
import { updateTicket } from '../lib/api';
import { postWritten, type WrittenComment } from '../lib/entry';
import { sleep } from '../lib/time';

// Approve closes the ticket and has Docket merge its pull requests. In an app merged by hand, it waits
// for the merge on GitHub. `short` keeps the label to one word, the icon and the tooltip tell the merge.
// `leave`: approving ends the visit of the ticket's page. The owner is back on the list before the ticket
// is approved, to see it move to Merging, or to Doing to follow up.
// `take`: the comment written next to it leaves with the approval, for the agent to do next. Taken at the
// click, its composer may be gone by the time it is posted, right before the approval: a claim listening
// tells both as one. `wakes`: no agent listens on the ticket, and this session is woken up to read that comment.
// `followUp`: a comment is written. Its agent has something to do about it, so the button turns to Merge & follow
// up: the ticket goes back to doing, its pull requests approved, until the agent hands it back for review.
const props = defineProps<{
  ticket: Pick<TicketDetail, 'id' | 'app' | 'prs'>;
  short?: boolean;
  leave?: () => Promise<void>;
  take?: () => WrittenComment | null;
  wakes?: TicketSession | null;
  followUp?: boolean;
}>();

// Long enough for the list to show the ticket where it was before it moves.
const SETTLE_MS = 500;

const approving = ref(false);

const app = computed(() => appsByKey.value.get(props.ticket.app));
const toMerge = computed(() => props.ticket.prs.filter(isUnmerged));
const names = computed(() => toMerge.value.map((pr) => `PR #${pr.number}`).join(', '));
const byHand = computed(() => app.value?.manualMerge === true && toMerge.value.length > 0);
const merges = computed(() => !byHand.value && toMerge.value.length > 0);
const look = computed(() => lookOf(merges.value, props.followUp === true, props.short === true));
const hint = computed(() => {
  if (byHand.value) return `Merge ${names.value} on GitHub first: ${app.value?.name} is merged by hand.`;
  const merging = merges.value ? `Docket merges ${names.value}, as soon as it can be merged` : '';
  if (props.followUp) return `${merging ? `${merging}, and the` : 'The'} agent follows up on your comment, in Doing.`;
  return merging ? `${merging}.` : undefined;
});

async function approve(): Promise<void> {
  const { id } = props.ticket;
  const words = props.take?.() ?? null;
  const toWake = words ? props.wakes : null;
  approving.value = true;
  if (props.leave) {
    await props.leave();
    await sleep(SETTLE_MS);
  }
  const done = await attempt(async () => {
    await postWritten(id, words);
    return updateTicket(id, words ? { status: 'doing', approve: true } : { status: 'done' });
  });
  approving.value = false;
  if (!done) return;
  requestRefresh();
  if (toWake) await wakeAgent(toWake);
}
</script>

<script lang="ts">
interface Look {
  label: string;
  icon: LucideIcon;
  tone: 'btn-approve' | 'btn-follow-up';
}

// Approve closes the ticket, in green. Following up keeps it open for its agent, in another hue.
function lookOf(merges: boolean, followUp: boolean, short: boolean): Look {
  if (followUp)
    return { label: `${merges ? 'Merge' : 'Approve'} & follow up`, icon: CornerDownRight, tone: 'btn-follow-up' };
  return {
    label: merges && !short ? 'Approve and merge' : 'Approve',
    icon: merges ? GitMerge : Check,
    tone: 'btn-approve',
  };
}
</script>

<template>
  <!-- A disabled button shows no tooltip: the wrapper carries it. -->
  <span class="approve" v-tooltip="hint">
    <button type="button" :class="['btn', 'btn-sm', look.tone]" :disabled="approving || byHand" @click="approve">
      <component :is="look.icon" />
      {{ look.label }}
    </button>
  </span>
</template>

<style scoped>
.approve {
  display: inline-flex;
}
</style>
