<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import StateMessage from '../components/StateMessage.vue';
import { holdPage } from '../composables/pageReady';
import { isVisible, isVisibleSession, noAppShown } from '../composables/privacy';
import { pageData } from '../composables/resource';
import { isJournaled } from '../lib/activity';
import { fetchActivity, fetchLiveSessions, fetchTicket, fetchTickets } from '../lib/api';
import { now, startOfDay } from '../lib/time';
import ActivityFeed from '../overview/ActivityFeed.vue';
import { callsOf, splitByAge, type Call } from '../overview/calls';
import FirstLaunch from '../overview/FirstLaunch.vue';
import { useStripJoin } from '../overview/liquid';
import LiveSessions from '../overview/LiveSessions.vue';
import { sceneShape, useRackGlide, type Rack } from '../overview/rackGlide';
import SituationHeader from '../overview/SituationHeader.vue';
import { useSheetBeside } from '../overview/sheetBeside';
import { olderShown, onOthersShown, useStripInHand } from '../overview/state';
import StripRack from '../overview/StripRack.vue';
import { callStrip, stripSince, ticketStrip, type Strip } from '../overview/strips';
import StripSheet from '../overview/StripSheet.vue';

// The Overview, as the strip board of every app: a rack of strips on the left (what needs the owner, what the
// agents work on, what was closed today), and on the right the sheet of the strip in hand, where he reads and
// answers without opening the ticket. Under them, or on their right in a wide window, what the agents journaled
// last, and the sessions running without a ticket. The rack glides from what it showed to what it shows (rackGlide.ts), and the sheet turns from
// one strip to the next, beside it (sheetBeside.ts).

// Sessions start and stop without touching the database, so they are polled on top of live updates.
const SESSION_POLL_MS = 10_000;
const ACTIVITY_SHOWN = 12;

// The day the owner is in: it turns at his midnight, and what was done today starts over.
const today = computed(() => startOfDay(now.value));

defineOptions({ beforeRouteEnter: prefetch });
const tickets = overview.tickets.use(() => null);
watch(today, () => void tickets.reload());
const sessions = overview.sessions.use(() => null);
const activity = overview.activity.use(() => null);
holdPage(() => [tickets, sessions, activity].every((resource) => !resource.loading.value));

const poll = setInterval(() => void sessions.reload(), SESSION_POLL_MS);
onBeforeUnmount(() => clearInterval(poll));

const calls = computed(() => (tickets.data.value?.calls ?? []).filter((call) => isVisible(call.ticket)));
const loading = computed(() => tickets.loading.value);
const rack = computed<Rack>(() => {
  const byAge = splitByAge(calls.value, now.value);
  const strips = (group: 'working' | 'done' | 'waiting', of: TicketSummary[] = []) =>
    of.filter(isVisible).map((ticket) => ticketStrip(group, ticket));
  return {
    fresh: byAge.fresh.map(callStrip),
    older: byAge.older.map(callStrip),
    // The one waiting the longest first: the one to chase.
    onOthers: strips('waiting', tickets.data.value?.onOthers).sort((a, b) =>
      stripSince(a).localeCompare(stripSince(b)),
    ),
    working: strips('working', tickets.data.value?.working).sort((a, b) => stripSince(b).localeCompare(stripSince(a))),
    done: strips('done', tickets.data.value?.done),
  };
});
// The strips in sight, in the order of the rack. None while they load: the first strip is picked among all.
const strips = computed<Strip[]>(() => {
  if (loading.value) return [];
  const { fresh, older, onOthers, working, done } = rack.value;
  return [...fresh, ...(olderShown.value ? older : []), ...(onOthersShown.value ? onOthers : []), ...working, ...done];
});
const inHand = useStripInHand(() => strips.value);
const desk = ref<HTMLElement>();
const bay = ref<InstanceType<typeof StripRack>>();
const sheet = ref<InstanceType<typeof StripSheet>>();
const { scene, itemOf: stripOf } = useRackGlide(
  () => (tickets.data.value ? rack.value : null),
  computed<HTMLElement | null>(() => bay.value?.$el ?? null),
);
// The sheet first: a strip it slides to waits for it to be there before joining it.
useSheetBeside(
  desk,
  () => inHand.value?.key ?? null,
  () => sceneShape(scene.value),
);
useStripJoin(
  desk,
  () => inHand.value?.key ?? null,
  () => sceneShape(scene.value),
);

const untracked = computed(() =>
  (sessions.data.value ?? []).filter((session) => !session.ticketIds.length && isVisibleSession(session)),
);
const journal = computed(() =>
  (activity.data.value ?? []).filter((item) => isJournaled(item) && isVisible(item)).slice(0, ACTIVITY_SHOWN),
);
</script>

<script lang="ts">
const overview = {
  tickets: pageData(loadRack),
  sessions: pageData(fetchLiveSessions),
  activity: pageData(() => fetchActivity(120)),
};

async function prefetch(): Promise<void> {
  const { tickets, sessions, activity } = overview;
  await Promise.all([tickets.prefetch(null), sessions.prefetch(null), activity.prefetch(null)]);
}

interface NeedsYou {
  calls: Call[];
  onOthers: TicketSummary[]; // set aside by the owner, waiting on someone else
}

interface RackTickets extends NeedsYou {
  working: TicketSummary[];
  done: TicketSummary[]; // closed today
}

// The tickets of the rack, as one: a ticket that goes from a designator to another leaves one and shows under the
// other at once, and its strip flies there.
async function loadRack(): Promise<RackTickets> {
  const [needsYou, working, done] = await Promise.all([
    loadNeedsYou(),
    fetchTickets({ statuses: ['doing'] }),
    fetchTickets({ statuses: ['done'], closedSince: startOfDay(now.value) }),
  ]);
  return { ...needsYou, working, done };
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
</script>

<template>
  <div class="page">
    <h1 class="visually-hidden">Overview</h1>

    <FirstLaunch v-if="noAppShown" />

    <template v-else>
      <SituationHeader :calls="calls" :working="rack.working.length" />

      <div ref="desk" class="desk">
        <div class="side">
          <StripRack
            ref="bay"
            :scene="scene"
            :strip-of="stripOf"
            :loading="loading"
            :error="tickets.data.value ? null : tickets.error.value"
            @open="sheet?.write()"
          />
          <p class="keys">
            <span><kbd>j</kbd><kbd>k</kbd>next, previous strip</span>
            <span><kbd>↵</kbd>write in its sheet</span>
          </p>
        </div>
        <StripSheet ref="sheet" :strip="inHand" />
      </div>

      <div class="below">
        <section>
          <h2 class="heading">Activity</h2>
          <StateMessage v-if="activity.error.value && !activity.data.value" title="Could not load" tone="error">
            {{ activity.error.value }}
          </StateMessage>
          <div v-else-if="activity.loading.value" class="skeleton block" style="height: 240px" />
          <p v-else-if="!journal.length" class="quiet">What the agents journal, in every app, will appear here.</p>
          <ActivityFeed v-else :items="journal" />
        </section>

        <section v-if="untracked.length" class="untracked">
          <h2 class="heading">Running without a ticket</h2>
          <LiveSessions :sessions="untracked" />
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.page {
  max-width: 1320px;
  padding: var(--page-top) var(--s10) var(--s12);
}

/* The rack, and the sheet of the strip in hand beside it, each as tall as what it holds. */
.desk,
.below {
  display: grid;
  grid-template-columns: 432px minmax(0, 1fr);
  align-items: start;
  column-gap: 26px;
}

.desk {
  margin-top: var(--s5);
}

.keys {
  display: flex;
  gap: var(--s4);
  margin: 10px 0 0;
  padding: 0 4px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.keys kbd {
  margin-right: 4px;
}

/* What is not a strip, under the rack and the sheet, on their columns. */
.below {
  row-gap: var(--s8);
  margin-top: var(--s10);
}

.heading {
  margin-bottom: var(--s3);
  font-size: var(--text-lg);
}

.untracked {
  max-width: 520px;
}

.untracked .heading {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.quiet {
  max-width: 64ch;
  color: var(--ink-3);
}

.block {
  border-radius: var(--radius-md);
}

@media (max-width: 1180px) {
  .desk,
  .below {
    grid-template-columns: 340px minmax(0, 1fr);
  }
}

/* A wide window: what is not a strip stands on the right of the desk, which keeps its width when it can. From the
   sidebar (244), the desk from 1100 px (its sheet from 642), the column from 400, with the margins and the gap. */
@media (min-width: 1872px) {
  .page {
    display: grid;
    grid-template-columns: minmax(0, 1240px) minmax(400px, 1fr);
    column-gap: var(--s12);
    align-items: start;
    max-width: none;
  }

  /* The toasts center on the desk, not on the whole page with its column (App.vue). */
  .desk {
    grid-column: 1;
    anchor-name: --page;
  }

  .below {
    grid-area: 2 / 2;
    grid-template-columns: minmax(0, 1fr);
    max-width: 520px;
    margin-top: var(--s5);
  }
}

/* A large screen, shared whole: the rack and its sheet grow, and the two parts beside them stand side by side. */
@media (min-width: 2560px) {
  .page {
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  }

  .desk {
    grid-template-columns: minmax(432px, 1fr) minmax(0, 2fr);
  }

  .below {
    grid-template-columns: repeat(auto-fit, minmax(400px, 1fr));
    max-width: none;
  }

  .untracked {
    max-width: none;
  }
}

/* A narrow page: the sheet goes under the rack, nothing joins them. */
@media (max-width: 900px) {
  .page {
    padding: var(--page-top) var(--s6) var(--s10);
  }

  .desk,
  .below {
    grid-template-columns: minmax(0, 1fr);
    row-gap: var(--s5);
  }
}
</style>
