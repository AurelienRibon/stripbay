<script setup lang="ts">
import { GitBranch, Trash2 } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { isMovable } from '../../../src/core/move-rules';
import type { TicketDetail } from '../../../src/core/types';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import CopyButton from '../components/CopyButton.vue';
import RelTime from '../components/RelTime.vue';
import { requestRefresh } from '../composables/live';
import { visibleApps } from '../composables/privacy';
import { attempt } from '../composables/toast';
import { deleteTicket } from '../lib/api';
import { absoluteTime } from '../lib/time';
import AgentSection from './AgentSection.vue';
import MoveMenu from './MoveMenu.vue';
import PullRequestList from './PullRequestList.vue';

// Who works on it (the agent, started from here, and its sessions), where the work lives (branch, pull
// requests), when, and the ticket's own actions.
const props = defineProps<{ ticket: TicketDetail }>();

const router = useRouter();
// Only while nobody worked on it, and when there is another app to go to.
const movable = computed(() => isMovable(props.ticket) && visibleApps.value.length > 1);
const confirming = ref(false);
const deleting = ref(false);

async function remove(): Promise<void> {
  deleting.value = true;
  const done = await attempt(() => deleteTicket(props.ticket.id));
  deleting.value = false;
  if (!done) return;
  confirming.value = false;
  requestRefresh();
  await router.push(`/a/${props.ticket.app}`);
}
</script>

<template>
  <aside class="context">
    <!-- Keyed: the sessions of another ticket do not play as arrivals. -->
    <AgentSection :key="ticket.id" :ticket="ticket" class="agent" />

    <section class="block branch">
      <h2>Branch</h2>
      <p v-if="ticket.branch" class="value">
        <GitBranch class="icon" />
        <span class="mono truncate" :title="ticket.branch">{{ ticket.branch }}</span>
        <CopyButton :text="ticket.branch" title="Copy the branch name" />
      </p>
      <p v-else class="none">No branch yet</p>
    </section>

    <PullRequestList :ticket="ticket" class="prs" />

    <section class="block dates-block">
      <h2>Dates</h2>
      <dl class="dates">
        <dt>Created</dt>
        <dd :title="absoluteTime(ticket.createdAt)">
          <RelTime :at="ticket.createdAt" />
          <span class="by">by {{ ticket.createdBy === 'user' ? 'you' : 'an agent' }}</span>
        </dd>
        <dt>Updated</dt>
        <dd><RelTime :at="ticket.updatedAt" /></dd>
        <template v-if="ticket.closedAt">
          <dt>Closed</dt>
          <dd><RelTime :at="ticket.closedAt" /></dd>
        </template>
      </dl>
    </section>

    <div class="actions">
      <MoveMenu v-if="movable" :ticket="ticket" />
      <button type="button" class="btn btn-ghost btn-sm btn-danger" @click="confirming = true">
        <Trash2 />
        Delete ticket
      </button>
    </div>

    <ConfirmDialog
      :open="confirming"
      :title="`Delete ${ticket.id}?`"
      confirm-label="Delete ticket"
      :busy="deleting"
      @confirm="remove"
      @cancel="confirming = false"
    >
      Its timeline and artifact files are deleted too. This cannot be undone.
    </ConfirmDialog>
  </aside>
</template>

<style scoped>
.context {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
}

.block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

h2 {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.value {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 26px;
  font-size: var(--text-md);
}

.icon {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--ink-3);
}

.value .mono {
  flex: 1;
}

.none {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.dates {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 14px;
  margin: 0;
  font-size: var(--text-sm);
}

dt {
  color: var(--ink-3);
}

dd {
  margin: 0;
}

.by {
  margin-left: 6px;
  color: var(--ink-3);
}

.actions {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  margin-left: -8px;
}

/* Full width (narrow windows): two columns, the agent on the left. */
@container (min-width: 560px) {
  .context {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-areas:
      'agent branch'
      'agent prs'
      'agent dates'
      'agent actions';
    grid-template-rows: auto auto auto 1fr;
    gap: var(--s4) var(--s8);
  }

  .agent {
    grid-area: agent;
  }

  .branch {
    grid-area: branch;
  }

  .prs {
    grid-area: prs;
  }

  .dates-block {
    grid-area: dates;
  }

  .actions {
    grid-area: actions;
    align-self: start;
    justify-self: start;
  }
}
</style>
