<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import StateMessage from '../components/StateMessage.vue';
import { apps } from '../composables/apps';
import { holdPage } from '../composables/pageReady';
import { isVisible, isVisibleSession, visibleApps } from '../composables/privacy';
import { pageData } from '../composables/resource';
import { fetchActivity, fetchLiveSessions, fetchTicket, fetchTickets } from '../lib/api';
import { now, relativeTime, startOfDay } from '../lib/time';
import ActivityFeed from '../overview/ActivityFeed.vue';
import { callKey, callsOf, splitByAge, waitingSince, type Call } from '../overview/calls';
import FirstLaunch from '../overview/FirstLaunch.vue';
import FoldLine from '../overview/FoldLine.vue';
import LiveSessions from '../overview/LiveSessions.vue';
import NeedsYouItem from '../overview/NeedsYouItem.vue';
import SituationHeader from '../overview/SituationHeader.vue';
import { olderShown } from '../overview/state';
import WaitingOnOthers from '../overview/WaitingOnOthers.vue';
import WorkingRow from '../overview/WorkingRow.vue';

// Sessions start and stop without touching the database, so they are polled on top of live updates.
const SESSION_POLL_MS = 10_000;
const ACTIVITY_SHOWN = 12;

// The day the owner is in: it turns at his midnight, and what was done today starts over.
const today = computed(() => startOfDay(now.value));

defineOptions({ beforeRouteEnter: prefetch });
const needsYou = overview.needsYou.use(() => null);
const working = overview.working.use(() => null);
const done = overview.done.use(() => today.value);
const sessions = overview.sessions.use(() => null);
const activity = overview.activity.use(() => null);
holdPage(() => [needsYou, working, done, sessions, activity].every((resource) => !resource.loading.value));

const poll = setInterval(() => void sessions.reload(), SESSION_POLL_MS);
onBeforeUnmount(() => clearInterval(poll));

const waiting = computed(() => (needsYou.data.value?.calls ?? []).filter((call) => isVisible(call.ticket)));
const onOthers = computed(() => (needsYou.data.value?.onOthers ?? []).filter(isVisible));
const byAge = computed(() => splitByAge(waiting.value, now.value));
const oldest = computed(() => byAge.value.older.map(waitingSince).sort()[0]);
const workingSorted = computed(() =>
  (working.data.value ?? []).filter(isVisible).sort((a, b) => lastMove(b).localeCompare(lastMove(a))),
);
const doneToday = computed(() => (done.data.value ?? []).filter(isVisible));
const untracked = computed(() =>
  (sessions.data.value ?? []).filter((session) => !session.ticketIds.length && isVisibleSession(session)),
);
// What the agents and Docket journaled: the owner knows what he wrote himself.
const journal = computed(() =>
  (activity.data.value ?? [])
    .filter((item) => item.kind !== 'system' && item.author !== 'user' && isVisible(item))
    .slice(0, ACTIVITY_SHOWN),
);
const firstLaunch = computed(() => !apps.loading.value && !visibleApps.value.length);
</script>

<script lang="ts">
const overview = {
  needsYou: pageData(loadNeedsYou),
  working: pageData(() => fetchTickets({ statuses: ['doing'] })),
  done: pageData((day: string) => fetchTickets({ statuses: ['done'], closedSince: day })),
  sessions: pageData(fetchLiveSessions),
  activity: pageData(() => fetchActivity(120)),
};

async function prefetch(): Promise<void> {
  const { needsYou, working, done, sessions, activity } = overview;
  await Promise.all([
    needsYou.prefetch(null),
    working.prefetch(null),
    done.prefetch(startOfDay(now.value)),
    sessions.prefetch(null),
    activity.prefetch(null),
  ]);
}

interface NeedsYou {
  calls: Call[];
  onOthers: TicketSummary[]; // set aside by the owner, waiting on someone else
}

// The tickets that wait by their status, unless the owner set them aside, and those whose agent made a request it
// still needs.
async function loadNeedsYou(): Promise<NeedsYou> {
  const [waiting, unmerged, requesting] = await Promise.all([
    fetchTickets({ statuses: ['blocked', 'review'] }),
    fetchTickets({ mergeBlocked: true }),
    fetchTickets({ requesting: true }),
  ]);
  const onOthers = waiting.filter((ticket) => ticket.waiting);
  const byStatus = new Set([...waiting, ...unmerged].filter((ticket) => !ticket.waiting).map((ticket) => ticket.id));
  const ids = new Set([...byStatus, ...requesting.map((ticket) => ticket.id)]);
  return { calls: callsOf(await Promise.all([...ids].map(fetchTicket)), byStatus), onOthers };
}

function lastMove(ticket: TicketSummary): string {
  return ticket.lastEvent?.createdAt ?? ticket.updatedAt;
}
</script>

<template>
  <div class="page">
    <h1 class="visually-hidden">Overview</h1>

    <FirstLaunch v-if="firstLaunch" />

    <template v-else>
      <SituationHeader
        :calls="waiting"
        :older="byAge.older.length"
        :doing="workingSorted"
        :done-today="doneToday"
        class="situation"
      />

      <div class="layout">
        <section class="main">
          <h2 class="heading">Needs you</h2>
          <StateMessage v-if="needsYou.error.value && !needsYou.data.value" title="Could not load" tone="error">
            {{ needsYou.error.value }}
          </StateMessage>
          <div v-else-if="needsYou.loading.value" class="skeleton block" style="height: 180px" />
          <template v-else>
            <p v-if="!waiting.length" class="quiet">
              Nothing waits on you. Agent questions and requests, finished work to review and pull requests that could
              not be merged show up here.
            </p>
            <template v-else>
              <div class="panel">
                <NeedsYouItem
                  v-for="(call, index) in byAge.fresh"
                  :key="callKey(call)"
                  :call="call"
                  :first="index === 0"
                />
              </div>
              <template v-if="byAge.older.length">
                <FoldLine :open="olderShown" class="older" @toggle="olderShown = !olderShown">
                  <span class="older-count num">{{ byAge.older.length }} waiting for more than 3 days</span>
                  <span v-if="oldest" class="num">the oldest since {{ relativeTime(oldest, now) }}</span>
                </FoldLine>
                <div v-if="olderShown" class="panel">
                  <NeedsYouItem v-for="call in byAge.older" :key="callKey(call)" :call="call" :first="false" />
                </div>
              </template>
            </template>
            <WaitingOnOthers v-if="onOthers.length" :tickets="onOthers" />
          </template>
        </section>

        <aside class="rail">
          <section class="section">
            <h2 class="heading small">In progress</h2>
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

          <section class="section">
            <h2 class="heading small">Activity</h2>
            <StateMessage v-if="activity.error.value && !activity.data.value" title="Could not load" tone="error">
              {{ activity.error.value }}
            </StateMessage>
            <div v-else-if="activity.loading.value" class="skeleton block" style="height: 240px" />
            <p v-else-if="!journal.length" class="quiet">What the agents journal, in every app, will appear here.</p>
            <ActivityFeed v-else :items="journal" />
          </section>

          <section v-if="untracked.length" class="section quiet-section">
            <h2 class="heading small">Running without a ticket</h2>
            <LiveSessions :sessions="untracked" />
          </section>
        </aside>
      </div>
    </template>
  </div>
</template>

<style scoped>
.page {
  max-width: 1320px;
  padding: var(--s8) var(--s10) var(--s12);
}

.situation {
  margin-bottom: var(--s8);
}

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  gap: var(--s10);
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

.quiet-section .heading {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

/* The calls folded for their age: how many, and since when, always in sight. */
.older {
  margin-top: var(--s3);
}

.older-count {
  color: var(--ink-2);
  font-weight: 600;
}

.older + .panel {
  margin-top: var(--s2);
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
  padding-top: 5px;
}

.rail .quiet-section {
  margin-top: var(--s8);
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
