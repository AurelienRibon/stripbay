<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { leavesToDo } from '../../../src/core/delete-agent-rules';
import type { TicketDetail, TicketSession } from '../../../src/core/types';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import WhyDisabled from '../components/WhyDisabled.vue';
import { requestRefresh } from '../composables/live';
import { attempt, showTicketToast } from '../composables/toast';
import { deleteAgent } from '../lib/api';
import { sessionLabel } from './sessions';

// Takes a session that does not run anymore off the ticket, after a confirmation, for another agent to take over: its
// work stays.
const props = defineProps<{ session: TicketSession; ticket: TicketDetail; blocked: string | null }>();

const confirming = ref(false);
const deleting = ref(false);
const freed = computed(() => leavesToDo(props.ticket, props.session.sessionId));

async function remove(): Promise<void> {
  deleting.value = true;
  const deleted = await attempt(() => deleteAgent(props.session.ticketId, props.session.sessionId));
  deleting.value = false;
  if (!deleted) return;
  confirming.value = false;
  showTicketToast(props.session.ticketId, 'agent deleted');
  requestRefresh();
}
</script>

<template>
  <WhyDisabled
    hint="Removes it from the ticket, for another agent to take over. What it wrote and made stays."
    :reason="blocked"
  >
    <button type="button" class="btn btn-ghost btn-sm delete" :disabled="blocked !== null" @click="confirming = true">
      <Trash2 />
      Delete agent
    </button>
  </WhyDisabled>

  <ConfirmDialog
    :open="confirming"
    title="Delete this agent?"
    confirm-label="Delete agent"
    :busy="deleting"
    @confirm="remove"
    @cancel="confirming = false"
  >
    {{ sessionLabel(session) }} leaves the ticket and cannot be resumed from here anymore. Its work stays: timeline,
    files, branch and worktree.
    <template v-if="freed">The ticket goes back to Todo, where you can launch another agent on it.</template>
  </ConfirmDialog>
</template>

<style scoped>
.delete {
  color: var(--ink-3);
}

.delete:hover {
  background: var(--red-soft);
  color: var(--red);
}
</style>
