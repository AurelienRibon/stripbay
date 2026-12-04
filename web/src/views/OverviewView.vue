<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';
import { computed, onBeforeUnmount } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import StateMessage from '../components/StateMessage.vue';
import { apps } from '../composables/apps';
import { holdPage } from '../composables/pageReady';
import { isVisible, isVisibleSession, visibleApps } from '../composables/privacy';
import { useResource } from '../composables/resource';
import { fetchActivity, fetchLiveSessions, fetchTicket, fetchTickets } from '../lib/api';
import { now, relativeTime } from '../lib/time';
import ActivityFeed from '../overview/ActivityFeed.vue';
import AppStrip, { type AppTile } from '../overview/AppStrip.vue';
import { callKey, callKind, callsOf, splitByAge, waitingSince, type Call, type CallKind } from '../overview/calls';
import FirstLaunch from '../overview/FirstLaunch.vue';
import LiveSessions from '../overview/LiveSessions.vue';
import NeedsYouItem from '../overview/NeedsYouItem.vue';
import { appFilter, olderShown } from '../overview/state';
import WorkingRow from '../overview/WorkingRow.vue';

// Sessions start and stop without touching the database, so they are polled on top of live updates.
const SESSION_POLL_MS = 10_000;
const ACTIVITY_SHOWN = 12;

const needsYou = useResource(loadNeedsYou);
const working = useResource(() => fetchTickets({ statuses: ['doing'] }));
const sessions = useResource(fetchLiveSessions);
const activity = useResource(() => fetchActivity(120));
holdPage(() => [needsYou, working, sessions, activity].every((resource) => !resource.loading.value));

const poll = setInterval(() => void sessions.reload(), SESSION_POLL_MS);
onBeforeUnmount(() => clearInterval(poll));

const allCalls = computed(() => (needsYou.data.value ?? []).filter((call) => isVisible(call.ticket)));
const allWorking = computed(() => (working.data.value ?? []).filter(isVisible));
// The apps where something goes on. One alone needs no strip: there is nothing to tell apart.
const tiles = computed(() =>
  visibleApps.value
    .map((app): AppTile => {
      const waiting = allCalls.value.filter((call) => call.ticket.app === app.key).length;
      return { app, waiting, doing: allWorking.value.filter((ticket) => ticket.app === app.key).length };
    })
    .filter((tile) => tile.waiting || tile.doing),
);
// An app that went quiet has no tile left to unselect it: the page shows them all again.
const shownApp = computed(() =>
  tiles.value.some((tile) => tile.app.key === appFilter.value) ? appFilter.value : null,
);
const inShownApp = (item: { app: string }) => shownApp.value === null || item.app === shownApp.value;

const waiting = computed(() => allCalls.value.filter((call) => inShownApp(call.ticket)));
const byAge = computed(() => splitByAge(waiting.value, now.value));
const oldest = computed(() => byAge.value.older.map(waitingSince).sort()[0]);

const workingSorted = computed(() =>
  allWorking.value.filter(inShownApp).sort((a, b) => lastMove(b).localeCompare(lastMove(a))),
);
const untracked = computed(() =>
  (sessions.data.value ?? []).filter((session) => !session.ticketIds.length && isVisibleSession(session)),
);
// What the agents and Docket journaled: the owner knows what he wrote himself.
const journal = computed(() =>
  (activity.data.value ?? [])
    .filter((item) => item.kind !== 'system' && item.author !== 'user' && isVisible(item) && inShownApp(item))
    .slice(0, ACTIVITY_SHOWN),
);
const breakdown = computed(() => {
  const count = (kind: CallKind) => waiting.value.filter((call) => callKind(call) === kind).length;
  const [reviews, unmerged] = [count('review'), count('unmerged')];
  const parts = [plural(count('question'), 'question'), plural(count('request'), 'request')];
  return [...parts, reviews ? `${reviews} to review` : '', unmerged ? `${unmerged} not merged` : '']
    .filter(Boolean)
    .join(', ');
});
const firstLaunch = computed(() => !apps.loading.value && !visibleApps.value.length);
</script>

<script lang="ts">
// The tickets that wait by their status, and those whose agent made a request it still needs.
async function loadNeedsYou(): Promise<Call[]> {
  const [waiting, unmerged, requesting] = await Promise.all([
    fetchTickets({ statuses: ['blocked', 'review'] }),
    fetchTickets({ mergeBlocked: true }),
    fetchTickets({ requesting: true }),
  ]);
  const byStatus = new Set([...waiting, ...unmerged].map((ticket) => ticket.id));
  const ids = new Set([...byStatus, ...requesting.map((ticket) => ticket.id)]);
  return callsOf(await Promise.all([...ids].map(fetchTicket)), byStatus);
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

    <template v-else>
      <AppStrip v-if="tiles.length > 1" v-model="appFilter" :tiles="tiles" class="strip" />

      <div class="layout">
        <section class="main">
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
            Nothing waits on you. Agent questions and requests, finished work to review and pull requests that could not
            be merged show up here.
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
              <button type="button" class="older" :aria-expanded="olderShown" @click="olderShown = !olderShown">
                <ChevronDown aria-hidden="true" />
                <span class="older-count num">{{ byAge.older.length }} waiting for more than 3 days</span>
                <span v-if="oldest" class="num">the oldest since {{ relativeTime(oldest, now) }}</span>
              </button>
              <div v-if="olderShown" class="panel">
                <NeedsYouItem v-for="call in byAge.older" :key="callKey(call)" :call="call" :first="false" />
              </div>
            </template>
          </template>
        </section>

        <aside class="rail">
          <section class="section">
            <h2 class="heading small">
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

.strip {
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

/* The calls folded for their age: how many, and since when, always in sight. */
.older {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  margin-top: var(--s3);
  padding: 9px var(--s4);
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius-md);
  background: none;
  color: var(--ink-3);
  font-size: var(--text-sm);
  text-align: left;
  cursor: pointer;
}

.older:hover {
  border-style: solid;
  color: var(--ink-2);
}

.older svg {
  flex: none;
  width: 15px;
  height: 15px;
  rotate: -90deg;
  transition: rotate 200ms var(--ease-out);
}

.older[aria-expanded='true'] svg {
  rotate: 0deg;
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
