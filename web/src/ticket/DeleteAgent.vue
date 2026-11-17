<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next';
import { ref } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import WhyDisabled from '../components/WhyDisabled.vue';
import { requestRefresh } from '../composables/live';
import { attempt, showTicketToast } from '../composables/toast';
import { deleteAgent } from '../lib/api';
import { sessionLabel } from './sessions';

// Forgets a session that does not run anymore, after a confirmation: an agent launched by mistake leaves the
// ticket as it was before it.
const props = defineProps<{ session: TicketSession; blocked: string | null }>();

const confirming = ref(false);
const deleting = ref(false);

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
    hint="Removes it from the ticket, with the entries it wrote. A ticket it holds goes back to todo. Its worktree stays on disk."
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
    {{ sessionLabel(session) }} leaves the ticket, with the entries it wrote in the timeline. It cannot be resumed from
    here anymore. Its worktree stays on disk.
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
