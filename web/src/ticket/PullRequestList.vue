<script setup lang="ts">
import { RefreshCw } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import { isRecheckingConflict, isUnmerged } from '../../../src/core/pr-rules';
import type { PullRequest, TicketDetail } from '../../../src/core/types';
import RelTime from '../components/RelTime.vue';
import { requestRefresh } from '../composables/live';
import { visibleAppOfTicketId } from '../composables/privacy';
import { attempt } from '../composables/toast';
import { vTooltip } from '../composables/tooltip';
import { refreshPrs } from '../lib/api';
import { PR_STATE_META, prFacts } from '../lib/prs';

// The pull requests of the ticket with their state, CI, reviews and conflicts, as the server last read
// them on GitHub. Opening the ticket reads them again, and so does the button.
const props = defineProps<{ ticket: TicketDetail }>();

const refreshing = ref(false);
const lastRead = computed(
  () =>
    props.ticket.prs
      .map((pr) => pr.refreshedAt)
      .filter((at) => at !== null)
      .sort()
      .at(-1) ?? null,
);

async function refresh(): Promise<void> {
  if (refreshing.value) return;
  refreshing.value = true;
  const done = await attempt(() => refreshPrs(props.ticket.id));
  refreshing.value = false;
  if (done) requestRefresh();
}

// Tickets of hidden private apps stay out of sight here too.
function otherTickets(pr: PullRequest): string[] {
  return pr.links
    .map((link) => link.ticketId)
    .filter((id) => id !== props.ticket.id && visibleAppOfTicketId(id) !== undefined);
}

// Its merge waits for GitHub to be read.
function isApproved(pr: PullRequest): boolean {
  return isUnmerged(pr) && pr.links.some((link) => link.ticketId === props.ticket.id && link.approved);
}

watch(
  () => props.ticket.id,
  () => {
    if (props.ticket.prs.some(isUnmerged)) void refresh();
  },
  { immediate: true },
);
</script>

<template>
  <section v-if="ticket.prs.length" class="prs">
    <h2>
      Pull requests
      <span v-if="ticket.prs.length > 1" class="num count">{{ ticket.prs.length }}</span>
      <button
        type="button"
        class="btn btn-ghost btn-sm btn-icon refresh"
        :disabled="refreshing"
        v-tooltip="refreshing ? 'Reading GitHub' : 'Read GitHub again'"
        aria-label="Refresh the pull requests"
        @click="refresh"
      >
        <RefreshCw :class="{ spinning: refreshing }" />
      </button>
    </h2>

    <article v-for="pr in ticket.prs" :key="pr.url" :class="['pr', `tone-${PR_STATE_META[pr.state].tone}`]">
      <component :is="PR_STATE_META[pr.state].icon" class="icon" />
      <div class="body">
        <a :href="pr.url" target="_blank" rel="noopener noreferrer" class="title">
          <span class="num number">#{{ pr.number }}</span>
          {{ pr.title || 'Pull request' }}
        </a>
        <p class="facts">
          <span class="state">{{ PR_STATE_META[pr.state].label }}</span>
          <span v-for="fact in prFacts(pr)" :key="fact.label" :class="['fact', `tone-${fact.tone}`]">{{
            fact.label
          }}</span>
        </p>
        <p v-if="otherTickets(pr).length" class="shared">
          Also for
          <template v-for="(id, index) in otherTickets(pr)" :key="id">
            <RouterLink :to="`/t/${id}`" class="callsign other">{{ id }}</RouterLink>{{
              index < otherTickets(pr).length - 1 ? ', ' : ''
            }}
          </template>
        </p>
        <p v-if="isRecheckingConflict(pr)" class="blocker tone-amber">Approved, GitHub is checking for conflicts</p>
        <p v-else-if="pr.mergeBlocker" :class="['blocker', pr.fixingSince ? 'tone-amber' : 'tone-red']">
          Approved, not merged: {{ pr.mergeBlocker }}{{ pr.fixingSince ? ', an agent is fixing it' : '' }}
        </p>
        <p v-if="pr.refreshError" class="stale">
          {{ isApproved(pr) ? 'Approved, not merged' : 'May be out of date' }}, Stripbay could not read GitHub:
          {{ pr.refreshError }}
        </p>
      </div>
    </article>

    <p v-if="lastRead" class="read">Read on GitHub <RelTime :at="lastRead" /></p>
  </section>
</template>

<style scoped>
.prs {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

h2 {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 22px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.count {
  color: var(--ink-4);
}

.refresh {
  margin: -4px -6px -4px auto;
}

.spinning {
  animation: spin 900ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.pr {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr);
  gap: 8px;
}

.icon {
  width: 14px;
  height: 14px;
  margin-top: 3px;
  color: var(--tone);
}

.body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.title {
  font-size: var(--text-md);
  font-weight: 500;
  line-height: 1.4;
  text-wrap: pretty;
}

.title:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
  text-decoration-color: var(--line-strong);
}

.number {
  color: var(--ink-3);
}

.facts {
  display: flex;
  flex-wrap: wrap;
  column-gap: 6px;
  font-size: var(--text-sm);
}

.state {
  color: var(--tone);
  font-weight: 500;
}

.fact {
  color: var(--tone);
}

.fact::before {
  content: '·';
  margin-right: 6px;
  color: var(--ink-4);
}

.shared,
.read {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.other {
  color: var(--ink-2);
  font-weight: 500;
}

.other:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.blocker {
  color: var(--tone);
  font-size: var(--text-sm);
  font-weight: 500;
}

.stale {
  color: var(--amber);
  font-size: var(--text-sm);
}

.read {
  font-size: var(--text-xs);
}
</style>
