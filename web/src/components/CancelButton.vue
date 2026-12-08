<script setup lang="ts">
import { CircleSlash, GitPullRequestClosed } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { isUnmerged } from '../../../src/core/pr-rules';
import type { TicketDetail } from '../../../src/core/types';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { vTooltip } from '../composables/tooltip';
import { updateTicket } from '../lib/api';
import { postWritten, type WrittenComment } from '../lib/entry';

// The owner gives up on the idea: the ticket is dropped (a normal closed ticket, not a failure) and Stripbay
// closes the pull requests only this ticket needed, branches kept. `take`: the comment written next to it says
// why, and leaves with it.
const props = defineProps<{ ticket: Pick<TicketDetail, 'id' | 'prs'>; take?: () => WrittenComment | null }>();
const emit = defineEmits<{ cancelled: [] }>();

const cancelling = ref(false);

const toClose = computed(() =>
  props.ticket.prs.filter((pr) => isUnmerged(pr) && pr.links.every((link) => link.ticketId === props.ticket.id)),
);
const hint = computed(() => {
  const names = toClose.value.map((pr) => `PR #${pr.number}`).join(', ');
  return names ? `Closes ${names} without merging, and the ticket.` : 'Closes the ticket without doing it.';
});

async function cancel(): Promise<void> {
  const { id } = props.ticket;
  const words = props.take?.() ?? null;
  cancelling.value = true;
  const done = await attempt(async () => {
    await postWritten(id, words);
    return updateTicket(id, { status: 'dropped' });
  });
  cancelling.value = false;
  if (!done) return;
  requestRefresh();
  emit('cancelled');
}
</script>

<template>
  <button type="button" class="btn btn-sm" v-tooltip="hint" :disabled="cancelling" @click="cancel">
    <component :is="toClose.length ? GitPullRequestClosed : CircleSlash" />
    Cancel and close
  </button>
</template>
