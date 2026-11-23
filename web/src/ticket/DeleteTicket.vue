<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { TicketDetail, TicketSession } from '../../../src/core/types';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { deleteTicket } from '../lib/api';
import { sessionLabel } from './sessions';

// Deletes the ticket, after a confirmation that offers to stop and delete its agents running in the background
// first, ticked by default: left alone, they would go on working on a ticket that is gone. Unticked, the ticket
// goes alone. An agent in a terminal is left to the owner, who sits in front of it.
const props = defineProps<{ ticket: TicketDetail }>();

const router = useRouter();
const confirming = ref(false);
const withAgents = ref(true);
const deleting = ref(false);
const agents = computed(() => props.ticket.sessions.filter((session) => session.live?.jobId));

function ask(): void {
  withAgents.value = true;
  confirming.value = true;
}

async function remove(): Promise<void> {
  deleting.value = true;
  const removeAgents = withAgents.value && agents.value.length > 0;
  const done = await attempt(() => deleteTicket(props.ticket.id, removeAgents));
  deleting.value = false;
  if (!done) return;
  confirming.value = false;
  requestRefresh();
  await router.push(`/a/${props.ticket.app}`);
}

// Who stops, what is kept of them, and the other ticket one of them leaves.
function agentsNote(sessions: TicketSession[]): string {
  const kept =
    sessions.length > 1 ? 'their conversations and worktrees are kept' : 'its conversation and worktree are kept';
  const elsewhere = sessions
    .filter((session) => session.claimedElsewhere)
    .map((session) => ` ${sessionLabel(session)} holds another ticket too, and stops there as well.`);
  return `${sessions.map(sessionLabel).join(', ')}: ${kept}.${elsewhere.join('')}`;
}
</script>

<template>
  <button type="button" class="btn btn-ghost btn-sm btn-danger" @click="ask">
    <Trash2 />
    Delete ticket
  </button>

  <ConfirmDialog
    :open="confirming"
    :title="`Delete ${ticket.id}?`"
    confirm-label="Delete ticket"
    :busy="deleting"
    @confirm="remove"
    @cancel="confirming = false"
  >
    Its timeline and artifact files are deleted too. This cannot be undone.
    <template v-if="agents.length" #options>
      <label class="check">
        <input v-model="withAgents" type="checkbox" />
        <span class="label">Stop and delete {{ agents.length > 1 ? `its ${agents.length} agents` : 'its agent' }}</span>
        <span class="hint">{{ agentsNote(agents) }}</span>
      </label>
    </template>
  </ConfirmDialog>
</template>

<style scoped>
.check {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 2px 8px;
  margin-top: var(--s4);
  cursor: pointer;
}

.check input {
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--accent);
}

.label {
  font-weight: 500;
}

.hint {
  grid-column: 2;
  color: var(--ink-3);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}
</style>
