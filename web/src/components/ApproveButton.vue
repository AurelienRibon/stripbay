<script setup lang="ts">
import {
  ArrowBigUp,
  Check,
  CornerDownRight,
  GitMerge,
  GitPullRequest,
  MousePointerClick,
  type LucideIcon,
} from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { isUnmerged } from '../../../src/core/pr-rules';
import type { TicketDetail, TicketPatch, TicketSession } from '../../../src/core/types';
import { appsByKey } from '../composables/apps';
import { requestRefresh } from '../composables/live';
import { useShiftHover } from '../composables/shiftHover';
import { attempt } from '../composables/toast';
import { wakeAgent } from '../composables/wake';
import { updateTicket } from '../lib/api';
import { postWritten, type WrittenComment } from '../lib/entry';
import { mergesOnApproval } from '../lib/prs';
import { sleep } from '../lib/time';
import WakeRing from './WakeRing.vue';

// Approve closes the ticket and has Docket merge its pull requests. In an app merged by hand, it waits
// for the merge on GitHub. `short` keeps the label to one word, the icon and the tooltip tell the merge.
// `leave`: approving ends the visit of the ticket's page. The owner is back on the list before the ticket
// is approved, to see it move to Merging, or to Doing to follow up.
// `take`: the comment written next to it leaves with the approval, for the agent to do next. Taken at the
// click, its composer may be gone by the time it is posted, right before the approval: a claim listening
// tells both as one. `wakes`: no agent listens on the ticket, and this session is woken up to read that comment.
// `followUp`: a comment is written. Its agent has something to do about it, so the button turns to Merge & continue:
// the ticket goes back to doing, its pull requests approved, until the agent hands it back for review. Ringed when
// that wakes the agent up.
// Shift-click closes the ticket and leaves its pull requests open, for others to take on while the owner moves on:
// Docket merges none, and in an app merged by hand it closes before the merge. Its tooltip tells the keys, and Shift
// held over the button shows what it does.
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
const { shifted, hover } = useShiftHover();

const app = computed(() => appsByKey.value.get(props.ticket.app));
const toMerge = computed(() => props.ticket.prs.filter(isUnmerged));
const names = computed(() => toMerge.value.map((pr) => `PR\u00a0#${pr.number}`).join(', ')); // never broken apart
const byHand = computed(() => app.value?.manualMerge === true && toMerge.value.length > 0);
const merges = computed(() => mergesOnApproval(props.ticket, app.value));
const leavesOpen = computed(() => shifted.value && toMerge.value.length > 0);
const look = computed(() =>
  leavesOpen.value
    ? leaveOpenLook(toMerge.value.length, props.short === true)
    : lookOf(merges.value, props.followUp === true, props.short === true),
);
const wakesNow = computed(() => (props.followUp && !leavesOpen.value ? props.wakes : null));
const hint = computed(() => {
  const many = toMerge.value.length > 1;
  if (leavesOpen.value) return `Closes the ticket without merging: ${names.value} ${many ? 'stay' : 'stays'} open.`;
  if (byHand.value) return `Merge ${names.value} on GitHub first: ${app.value?.name} is merged by hand.`;
  const merging = merges.value ? `Docket merges ${names.value}, as soon as it can be merged` : '';
  if (props.followUp) return `${merging ? `${merging}, then the` : 'The'} agent continues with your comment, in Doing.`;
  return merging ? `${merging}.` : '';
});
// What the Shift-click does, told under the hint until Shift is held.
const shortcut = computed(() =>
  toMerge.value.length && !leavesOpen.value ? `to close it and leave ${names.value} open.` : '',
);

async function approve(event: MouseEvent): Promise<void> {
  const { id } = props.ticket;
  const leaveOpen = event.shiftKey && toMerge.value.length > 0;
  const words = props.take?.() ?? null;
  const toWake = words && !leaveOpen ? props.wakes : null;
  approving.value = true;
  if (props.leave) {
    await props.leave();
    await sleep(SETTLE_MS);
  }
  const done = await attempt(async () => {
    await postWritten(id, words);
    return updateTicket(id, patchOf(words !== null, leaveOpen));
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
}

// GitMerge whenever Docket merges: next to Continue, it is what tells Merge & continue apart.
function lookOf(merges: boolean, followUp: boolean, short: boolean): Look {
  const icon = merges ? GitMerge : followUp ? CornerDownRight : Check;
  if (followUp) return { label: `${merges ? 'Merge' : 'Approve'} & continue`, icon };
  return { label: merges && !short ? 'Approve & merge' : 'Approve', icon };
}

function leaveOpenLook(prs: number, short: boolean): Look {
  return { label: short ? 'Close' : `Close, leave ${prs > 1 ? 'PRs' : 'PR'} open`, icon: GitPullRequest };
}

// Leaving the pull requests open closes the ticket, words or not: they go with it, for its agent to read.
function patchOf(written: boolean, leaveOpen: boolean): TicketPatch {
  if (leaveOpen) return { status: 'done', leavePrsOpen: true };
  return written ? { status: 'doing', approve: true } : { status: 'done' };
}
</script>

<template>
  <WakeRing :wakes="wakesNow" v-on="hover">
    <button
      type="button"
      class="btn btn-sm btn-approve"
      :disabled="approving || (byHand && !leavesOpen)"
      @click="approve"
    >
      <component :is="look.icon" />
      {{ look.label }}
    </button>
    <template v-if="hint || shortcut" #hint>
      {{ hint }}
      <span v-if="shortcut" :class="['shortcut', { below: hint }]"
        ><kbd><ArrowBigUp />Shift</kbd> + <kbd><MousePointerClick />Click</kbd> {{ shortcut }}</span
      >
    </template>
  </WakeRing>
</template>

<style scoped>
/* Keys drawn on the dark bubble of the tooltip, in its own ink. */
.shortcut {
  display: block;
}

.below {
  margin-top: 4px;
  padding-top: 5px;
  border-top: 1px solid color-mix(in srgb, var(--canvas) 18%, transparent);
}

.shortcut kbd {
  display: inline-flex;
  gap: 3px;
  height: 17px;
  vertical-align: middle;
  border-color: color-mix(in srgb, var(--canvas) 32%, transparent);
  background: color-mix(in srgb, var(--canvas) 10%, transparent);
  color: var(--canvas);
}

.shortcut svg {
  width: 11px;
  height: 11px;
}
</style>
