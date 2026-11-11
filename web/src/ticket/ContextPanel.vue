<script setup lang="ts">
import { GitBranch, GitPullRequest, Trash2 } from 'lucide-vue-next';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import type { TicketDetail } from '../../../src/core/types';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import CopyButton from '../components/CopyButton.vue';
import RelTime from '../components/RelTime.vue';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { deleteTicket } from '../lib/api';
import { shortUrl } from '../lib/format';
import { absoluteTime } from '../lib/time';
import SessionItem from './SessionItem.vue';

// Where the work lives (branch, PR), who did it (sessions, resumable), when, and the ticket's
// own actions.
const props = defineProps<{ ticket: TicketDetail }>();

const router = useRouter();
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
    <CopyButton
      :text="`Use the docket skill: claim ${ticket.id} and work on it.`"
      label="Copy agent prompt"
      title="A prompt to paste in a Claude Code session"
      class="prompt"
    />

    <section class="block branch">
      <h2>Branch</h2>
      <p v-if="ticket.branch" class="value">
        <GitBranch class="icon" />
        <span class="mono truncate" :title="ticket.branch">{{ ticket.branch }}</span>
        <CopyButton :text="ticket.branch" title="Copy the branch name" />
      </p>
      <p v-else class="none">No branch yet</p>
      <p v-if="ticket.prUrl" class="value">
        <GitPullRequest class="icon" />
        <a :href="ticket.prUrl" target="_blank" rel="noopener noreferrer" class="link truncate">
          {{ shortUrl(ticket.prUrl) }}
        </a>
      </p>
    </section>

    <section class="block sessions">
      <h2>
        Sessions
        <span v-if="ticket.sessions.length" class="num count">{{ ticket.sessions.length }}</span>
      </h2>
      <p v-if="!ticket.sessions.length" class="none">No agent session has worked on it</p>
      <SessionItem v-for="session in ticket.sessions" :key="session.sessionId" :session="session" />
    </section>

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

    <button type="button" class="btn btn-ghost btn-sm btn-danger delete" @click="confirming = true">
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
    </ConfirmDialog>
  </aside>
</template>

<style scoped>
.context {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
}

.prompt {
  align-self: stretch;
  height: 32px;
  border: 1px solid var(--line-strong);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  color: var(--ink);
}

.prompt:hover {
  background: var(--surface-2);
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

.count {
  color: var(--ink-4);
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

.link {
  color: var(--accent);
}

.link:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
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

.delete {
  align-self: flex-start;
  margin-left: -8px;
}

/* Full width (narrow windows): two columns, sessions on the right. */
@container (min-width: 560px) {
  .context {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-areas:
      'prompt sessions'
      'branch sessions'
      'dates sessions'
      'delete sessions';
    grid-template-rows: auto auto auto 1fr;
    gap: var(--s4) var(--s8);
  }

  .prompt {
    grid-area: prompt;
  }

  .branch {
    grid-area: branch;
  }

  .sessions {
    grid-area: sessions;
  }

  .dates-block {
    grid-area: dates;
  }

  .delete {
    grid-area: delete;
    align-self: start;
    justify-self: start;
  }
}
</style>
