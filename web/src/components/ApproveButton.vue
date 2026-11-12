<script setup lang="ts">
import { Check, GitMerge } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { isUnmerged } from '../../../src/core/pr-rules';
import type { TicketDetail } from '../../../src/core/types';
import { appsByKey } from '../composables/apps';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { updateTicket } from '../lib/api';

// Approve closes the ticket and has Docket merge its pull requests. In an app merged by hand, it waits
// for the merge on GitHub. `short` keeps the label to one word, the icon and the tooltip tell the merge.
const props = defineProps<{ ticket: Pick<TicketDetail, 'id' | 'app' | 'prs'>; short?: boolean }>();
const emit = defineEmits<{ approved: [] }>();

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
  <!-- A disabled button shows no tooltip: the wrapper carries it. -->
  <span class="approve" :title="hint">
    <button type="button" class="btn btn-sm btn-approve" :disabled="approving || byHand" @click="approve">
      <component :is="merges ? GitMerge : Check" />
      {{ merges && !short ? 'Approve and merge' : 'Approve' }}
    </button>
  </span>
</template>

<style scoped>
.approve {
  display: inline-flex;
}
</style>
