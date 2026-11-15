<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue';
import type { TicketDetail, TicketStatus, TicketSummary } from '../../../src/core/types';
import StateMessage from '../components/StateMessage.vue';
import { apps } from '../composables/apps';
import { holdPage } from '../composables/pageReady';
import { isVisible, isVisibleSession, visibleApps } from '../composables/privacy';
import { useResource } from '../composables/resource';
import { fetchActivity, fetchLiveSessions, fetchTicket, fetchTickets } from '../lib/api';
import ActivityFeed from '../overview/ActivityFeed.vue';
import FirstLaunch from '../overview/FirstLaunch.vue';
import LiveSessions from '../overview/LiveSessions.vue';
import NeedsYouItem from '../overview/NeedsYouItem.vue';
import WorkingRow from '../overview/WorkingRow.vue';

// Sessions start and stop without touching the database, so they are polled on top of live updates.
const SESSION_POLL_MS = 10_000;
const ACTIVITY_SHOWN = 20;

const needsYou = useResource(loadNeedsYou);
const working = useResource(() => fetchTickets({ statuses: ['doing'] }));
const sessions = useResource(fetchLiveSessions);
const activity = useResource(() => fetchActivity(120));
holdPage(() => [needsYou, working, sessions, activity].every((resource) => !resource.loading.value));

const poll = setInterval(() => void sessions.reload(), SESSION_POLL_MS);
onBeforeUnmount(() => clearInterval(poll));

const waiting = computed(() => (needsYou.data.value ?? []).filter(isVisible));
const workingSorted = computed(() =>
  (working.data.value ?? []).filter(isVisible).sort((a, b) => lastMove(b).localeCompare(lastMove(a))),
);
const untracked = computed(() =>
  (sessions.data.value ?? []).filter((session) => !session.ticketIds.length && isVisibleSession(session)),
);
const journal = computed(() =>
  (activity.data.value ?? []).filter((item) => item.kind !== 'system' && isVisible(item)).slice(0, ACTIVITY_SHOWN),
);
const breakdown = computed(() => {
  const count = (status: TicketStatus) => waiting.value.filter((ticket) => ticket.status === status).length;
  const [reviews, unmerged] = [count('review'), count('done')];
  const parts = [plural(count('blocked'), 'question'), reviews ? `${reviews} to review` : ''];
  return [...parts, unmerged ? `${unmerged} not merged` : ''].filter(Boolean).join(', ');
});
const firstLaunch = computed(() => !apps.loading.value && !visibleApps.value.length);
</script>

<script lang="ts">
// Questions first (an agent is stuck), then approved work Docket could not merge, then work to validate;
// most recent first in each.
const NEEDS_YOU_ORDER: TicketStatus[] = ['blocked', 'done', 'review'];

async function loadNeedsYou(): Promise<TicketDetail[]> {
  const [waiting, unmerged] = await Promise.all([
    fetchTickets({ statuses: ['blocked', 'review'] }),
    fetchTickets({ mergeBlocked: true }),
  ]);
  const details = await Promise.all([...waiting, ...unmerged].map((ticket) => fetchTicket(ticket.id)));
  const rank = (ticket: TicketDetail) => NEEDS_YOU_ORDER.indexOf(ticket.status);
  return details.sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt));
}

function plural(count: number, word: string): string {
  if (!count) return '';
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function lastMove(ticket: TicketSummary): string {
  return ticket.lastEvent?.createdAt ?? ticket.updatedAt;
}
</script>

<template>
  <div class="page">
    <h1 class="visually-hidden">Overview</h1>

    <FirstLaunch v-if="firstLaunch" />

    <div v-else class="layout">
      <div class="main">
        <section class="section">
          <h2 class="heading">
            Needs you
            <span v-if="waiting.length" class="count num attention">{{ waiting.length }}</span>
            <span v-if="breakdown" class="breakdown">{{ breakdown }}</span>
          </h2>
          <StateMessage v-if="needsYou.error.value && !needsYou.data.value" title="Could not load" tone="error">
            {{ needsYou.error.value }}
          </StateMessage>
          <div v-else-if="needsYou.loading.value" class="skeleton block" style="height: 180px" />
          <p v-else-if="!waiting.length" class="quiet">
            Nothing waits on you. Agent questions, finished work to review and pull requests that could not be merged
            show up here.
          </p>
          <div v-else class="stack">
            <NeedsYouItem v-for="ticket in waiting" :key="ticket.id" :ticket="ticket" />
          </div>
        </section>

        <section class="section">
          <h2 class="heading">
            In progress
            <span v-if="workingSorted.length" class="count num">{{ workingSorted.length }}</span>
          </h2>
          <StateMessage v-if="working.error.value && !working.data.value" title="Could not load" tone="error">
            {{ working.error.value }}
          </StateMessage>
          <div v-else-if="working.loading.value" class="skeleton block" style="height: 120px" />
          <p v-else-if="!workingSorted.length" class="quiet">
            No agent is on a ticket right now. To start one, copy the agent prompt of a ticket into a session.
          </p>
          <div v-else class="panel">
            <WorkingRow v-for="ticket in workingSorted" :key="ticket.id" :ticket="ticket" />
          </div>
        </section>
      </div>

      <aside class="rail">
        <section v-if="untracked.length" class="section quiet-section">
          <h2 class="heading small">Running without a ticket</h2>
          <LiveSessions :sessions="untracked" />
        </section>

        <section class="section">
          <h2 class="heading small">Activity</h2>
          <StateMessage v-if="activity.error.value && !activity.data.value" title="Could not load" tone="error">
            {{ activity.error.value }}
          </StateMessage>
          <div v-else-if="activity.loading.value" class="skeleton block" style="height: 240px" />
          <p v-else-if="!journal.length" class="quiet">Journal entries from every app will appear here.</p>
          <ActivityFeed v-else :items="journal" />
        </section>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.page {
  max-width: 1320px;
  padding: var(--s8) var(--s10) var(--s12);
}

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: var(--s12);
  align-items: start;
}

.section + .section {
  margin-top: var(--s10);
}

.heading {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: var(--s4);
  font-size: var(--text-2xl);
  letter-spacing: -0.01em;
}

.heading.small {
  margin-bottom: var(--s3);
  font-size: var(--text-lg);
  letter-spacing: 0;
}

.count {
  padding: 1px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 600;
}

.breakdown {
  color: var(--ink-3);
  font-size: var(--text-md);
  font-weight: 500;
  letter-spacing: 0;
}

.count.attention {
  background: var(--amber-soft);
  color: var(--amber);
}

.quiet-section .heading {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.stack {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

.panel {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.quiet {
  max-width: 64ch;
  color: var(--ink-3);
}

.quiet code,
.state code {
  font-size: 0.86em;
}

.block {
  border-radius: var(--radius-md);
}

.rail {
  padding-top: 6px;
}

@media (max-width: 1180px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 1000px) {
  .page {
    padding: var(--s6) var(--s6) var(--s10);
  }
}
</style>
