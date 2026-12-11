<script setup lang="ts">
import { RotateCcw } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { whyNotResettable } from '../../../src/core/reset-rules';
import type { TicketDetail, TicketSession } from '../../../src/core/types';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import WhyDisabled from '../components/WhyDisabled.vue';
import { requestRefresh } from '../composables/live';
import { attempt, showTicketToast } from '../composables/toast';
import { resetTicket } from '../lib/api';
import { sessionLabel } from './sessions';

// Starts the ticket over, after a confirmation: a description or an app got wrong, seen once its agent was at work.
// Its agents running in the background stop first. When it cannot be reset, the button stays, greyed, and its
// tooltip says why.
const props = defineProps<{ ticket: TicketDetail }>();

const confirming = ref(false);
const resetting = ref(false);
const blocked = computed(() => whyNotResettable(props.ticket));
const agents = computed(() => props.ticket.sessions.filter((session) => session.live?.jobId));

async function reset(): Promise<void> {
  resetting.value = true;
  const done = await attempt(() => resetTicket(props.ticket.id));
  resetting.value = false;
  if (!done) return;
  confirming.value = false;
  showTicketToast(props.ticket.id, 'reset');
  requestRefresh();
}

// Who stops first, and the other ticket one of them leaves.
function agentsNote(sessions: TicketSession[]): string {
  const elsewhere = sessions
    .filter((session) => session.claimedElsewhere)
    .map((session) => ` ${sessionLabel(session)} holds another ticket too, and stops there as well.`);
  return `${sessions.map(sessionLabel).join(', ')} ${sessions.length > 1 ? 'stop' : 'stops'} first.${elsewhere.join('')}`;
}
</script>

<template>
  <WhyDisabled hint="Start it over: everything since its creation goes" :reason="blocked">
    <button type="button" class="btn btn-ghost btn-sm" :disabled="blocked !== null" @click="confirming = true">
      <RotateCcw />
      Reset ticket
    </button>
  </WhyDisabled>

  <ConfirmDialog
    :open="confirming"
    :title="`Reset ${ticket.id}?`"
    confirm-label="Reset ticket"
    :busy="resetting"
    @confirm="reset"
    @cancel="confirming = false"
  >
    Its timeline and files go, its agents with their conversations, and their worktree and branch, uncommitted work
    included. It keeps its title and description, and starts over as new. This cannot be undone.
    <template v-if="agents.length" #options>
      <p class="note">{{ agentsNote(agents) }}</p>
    </template>
  </ConfirmDialog>
</template>

<style scoped>
.note {
  margin-top: var(--s3);
  color: var(--ink-3);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}
</style>
