<script setup lang="ts">
import { Check, GitMerge, Undo2 } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { isUnmerged } from '../../../src/core/pr-rules';
import type { TicketDetail } from '../../../src/core/types';
import { appsByKey } from '../composables/apps';
import { useDraft } from '../composables/drafts';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { updateTicket } from '../lib/api';
import EntryComposer from './EntryComposer.vue';

// Validate an agent's work: Approve closes the ticket and has Docket merge its pull requests, Send back
// asks for a comment and reopens it. In an app merged by hand, Approve waits for the merge on GitHub.
const props = defineProps<{ ticket: TicketDetail }>();
const emit = defineEmits<{ approved: [] }>();

const SEND_BACK = 'Send back';

// Opens on the composer when a send back was being written; Cancel drops it.
const draft = useDraft(() => props.ticket.id, SEND_BACK);
const sendingBack = ref(draft.value !== '');
const approving = ref(false);

const app = computed(() => appsByKey.value.get(props.ticket.app));
const toMerge = computed(() => props.ticket.prs.filter(isUnmerged));
const names = computed(() => toMerge.value.map((pr) => `PR #${pr.number}`).join(', '));
const byHand = computed(() => app.value?.manualMerge === true && toMerge.value.length > 0);
const merges = computed(() => !byHand.value && toMerge.value.length > 0);
const hint = computed(() => {
  if (byHand.value) return `Merge ${names.value} on GitHub first: ${app.value?.name} is merged by hand.`;
  return merges.value ? `Docket merges ${names.value}, as soon as it can be merged.` : undefined;
});

function cancel(): void {
  draft.value = '';
  sendingBack.value = false;
}

async function approve(): Promise<void> {
  approving.value = true;
  const done = await attempt(() => updateTicket(props.ticket.id, { status: 'done' }));
  approving.value = false;
  if (!done) return;
  requestRefresh();
  emit('approved');
}
</script>

<template>
  <div class="review-actions">
    <div v-if="!sendingBack" class="buttons">
      <button type="button" class="btn btn-sm" @click="sendingBack = true">
        <Undo2 />
        Send back
      </button>
      <!-- A disabled button shows no tooltip: the wrapper carries it. -->
      <span :title="hint">
        <button type="button" class="btn btn-sm btn-approve" :disabled="approving || byHand" @click="approve">
          <component :is="merges ? GitMerge : Check" />
          {{ merges ? 'Approve and merge' : 'Approve' }}
        </button>
      </span>
    </div>
    <EntryComposer
      v-else
      :ticket-id="ticket.id"
      :submit-label="SEND_BACK"
      placeholder="What needs to change? The agent reads this when it picks the ticket up again."
      then="todo"
      require-text
      autofocus
      :rows="2"
      @done="sendingBack = false"
    >
      <template #extra>
        <button type="button" class="btn btn-ghost btn-sm" @click="cancel">Cancel</button>
      </template>
    </EntryComposer>
  </div>
</template>

<style scoped>
.buttons {
  display: flex;
  justify-content: flex-end;
  gap: var(--s2);
}
</style>
