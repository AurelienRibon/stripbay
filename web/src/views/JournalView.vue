<script setup lang="ts">
import { Search } from 'lucide-vue-next';
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { JournalEntry } from '../../../src/core/types';
import StateMessage from '../components/StateMessage.vue';
import { holdPage } from '../composables/pageReady';
import { hidePrivate, visibleAppOfTicketId } from '../composables/privacy';
import { pageData } from '../composables/resource';
import { usePageTitle } from '../composables/title';
import BackgroundLoops from '../journal/BackgroundLoops.vue';
import JournalRow from '../journal/JournalRow.vue';
import { journalLines, matchesQuery, type JournalLine } from '../journal/lines';
import { fetchJournal } from '../lib/api';
import { now } from '../lib/time';

// Stripbay's own journal: what the server does in the background, and the problems it meets, live. A view to
// debug Stripbay: each entry unfolds into what the tools said. Beside it, the work the server repeats on its own.

// The loops run without writing anything: their last runs are polled on top of live updates.
const POLL_MS = 10_000;
const SHOWN_AT_MOST = 500; // what the server sends: stripbay journal reads them all
const LIT_MS = 2400; // a line that comes in live stays lit that long
const litFor = `${LIT_MS}ms`;

usePageTitle(() => 'Journal');

defineOptions({ beforeRouteEnter: () => journalData.prefetch(null) });
const journal = journalData.use(() => null);
holdPage(() => !journal.loading.value);
const poll = setInterval(() => void journal.reload(), POLL_MS);
onBeforeUnmount(() => clearInterval(poll));

const problemsOnly = ref(false);
const query = ref('');
const open = reactive(new Set<number>());

// An entry named in the address (/journal#2290, from the toast of a failure) unfolds, and comes into view once shown.
const route = useRoute();
const linked = computed(() => Number(/^#(\d+)$/.exec(route.hash)?.[1]) || null);
watch(
  linked,
  (id) => {
    if (id === null) return;
    open.add(id);
    problemsOnly.value = false;
    query.value = '';
  },
  { immediate: true },
);
const linkedShown = computed(() =>
  journal.data.value?.entries.some((entry) => entry.id === linked.value) ? linked.value : null,
);
watch(
  linkedShown,
  async (id) => {
    if (id === null) return;
    await nextTick();
    document.getElementById(`journal-${id}`)?.scrollIntoView({ block: 'center' });
  },
  { immediate: true },
);

const entries = computed(() => (journal.data.value?.entries ?? []).filter(isShown));
const problems = computed(() => entries.value.filter((entry) => entry.kind === 'problem').length);
const lines = computed(() =>
  journalLines(
    entries.value.filter(
      (entry) => (!problemsOnly.value || entry.kind === 'problem') && matchesQuery(entry, query.value),
    ),
    now.value,
  ),
);
// Only the lines that come in live arrive: those a filter brings back were there already.
const arriving = ref(false);
watch(journal.data, () => (arriving.value = true));
watch([problemsOnly, query, hidePrivate], () => (arriving.value = false));
const today = computed(() => {
  const todays = entries.value.filter((entry) => new Date(entry.at).toDateString() === new Date().toDateString());
  const troubled = todays.filter((entry) => entry.kind === 'problem').length;
  return `today: ${todays.length - troubled} actions, ${troubled} ${troubled === 1 ? 'problem' : 'problems'}`;
});

function toggle(id: number): void {
  if (!open.delete(id)) open.add(id);
}

// While private apps are hidden, an entry about one of their tickets is left out.
function isShown(entry: JournalEntry): boolean {
  return !hidePrivate.value || !entry.ticketId || visibleAppOfTicketId(entry.ticketId) !== undefined;
}

function lineKey(line: JournalLine): string {
  return 'entry' in line ? String(line.entry.id) : `day ${line.heading}`;
}
</script>

<script lang="ts">
const journalData = pageData(fetchJournal);
</script>

<template>
  <div class="page">
    <div class="main">
      <h1 class="heading">
        Journal
        <span v-if="entries.length" class="breakdown">{{ today }}</span>
      </h1>

      <StateMessage v-if="journal.error.value && !journal.data.value" title="Could not load" tone="error">
        {{ journal.error.value }}
      </StateMessage>
      <div v-else-if="journal.loading.value" class="skeleton block" />
      <StateMessage v-else-if="!entries.length" title="Nothing journaled yet">
        Stripbay writes here what it does on its own (pull requests merged, checkouts pulled, updates, agents launched)
        and the problems it meets on the way.
      </StateMessage>

      <div v-else class="list">
        <div class="tools">
          <label class="search">
            <Search />
            <input v-model="query" type="search" placeholder="Filter: fetch, BAY-106, update..." />
          </label>
          <div class="segmented" role="group" aria-label="Show">
            <button type="button" :aria-pressed="!problemsOnly" @click="problemsOnly = false">
              All <span class="num n">{{ entries.length }}</span>
            </button>
            <button type="button" :aria-pressed="problemsOnly" @click="problemsOnly = true">
              Problems <span class="num n">{{ problems }}</span>
            </button>
          </div>
        </div>
        <TransitionGroup tag="div" name="arrive" :css="arriving" :duration="{ enter: LIT_MS, leave: 0 }" class="lines">
          <template v-for="line in lines" :key="lineKey(line)">
            <JournalRow
              v-if="'entry' in line"
              :entry="line.entry"
              :open="open.has(line.entry.id)"
              :linked="line.entry.id === linked"
              @toggle="toggle(line.entry.id)"
            />
            <h3 v-else class="day">{{ line.heading }}</h3>
          </template>
        </TransitionGroup>
        <p v-if="!lines.length" class="none">Nothing matches.</p>
      </div>
      <p v-if="entries.length" class="foot">
        Kept 14 days, 5,000 entries at most{{
          entries.length >= SHOWN_AT_MOST ? `, the latest ${SHOWN_AT_MOST} here` : ''
        }}. Agents read it with <code>stripbay journal</code>.
      </p>
    </div>

    <BackgroundLoops v-if="journal.data.value" :loops="journal.data.value.loops" class="aside" />
  </div>
</template>

<style scoped>
.page {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: var(--s10);
  max-width: 1560px;
  padding: var(--page-top) var(--s10) var(--s12);
}

.heading {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: var(--s4);
  font-size: var(--text-2xl);
  font-weight: var(--title-weight);
  line-height: var(--head-height);
  letter-spacing: var(--title-tracking);
}

.breakdown {
  color: var(--ink-3);
  font-size: var(--text-md);
  font-weight: 500;
  line-height: 1.45;
  letter-spacing: 0;
}

.block {
  height: 320px;
  border-radius: var(--radius-md);
}

/* Clipped, not hidden: the tools, then the day headings below them, stick to the top of the page as it scrolls. */
.list {
  --tools-height: 47px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  overflow: clip;
}

.tools {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  box-sizing: border-box;
  height: var(--tools-height);
  align-items: center;
  gap: var(--s3);
  padding: var(--s2) var(--s3);
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}

.search {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--s2);
  height: 30px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--ink-3);
}

.search svg {
  width: 14px;
  height: 14px;
  flex: none;
}

.search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: none;
  color: var(--ink);
  font: inherit;
  font-size: var(--text-sm);
}

.n {
  color: var(--ink-3);
  font-weight: 600;
}

.day {
  position: sticky;
  top: var(--tools-height);
  z-index: 1;
  margin: 0;
  padding: 6px 16px;
  border-bottom: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: var(--text-xs);
  font-weight: 600;
}

.none {
  padding: var(--s6);
  color: var(--ink-3);
  text-align: center;
}

.foot {
  margin-top: var(--s3);
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.foot code {
  font-family: var(--font-mono);
  font-size: 0.95em;
}

.aside {
  position: sticky;
  top: var(--page-top);
  align-self: start;
  margin-top: calc(var(--head-height) + 23px);
}

/* A new entry fades in at the top, lit for a moment: a tint under its text, a layer of its own that only fades. */
.arrive-enter-active {
  isolation: isolate;
  transition: opacity 400ms var(--ease-out);
}

.arrive-enter-active:not(.day) {
  position: relative; /* the day headings stick */
}

.arrive-enter-active::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--accent-soft);
  opacity: 0;
  animation: lit v-bind(litFor) var(--ease-out);
}

.arrive-enter-from {
  opacity: 0;
}

@keyframes lit {
  from {
    opacity: 1;
  }
}

/* A large screen: the journal takes it whole, what runs in the background a part of it. */
@media (min-width: 2560px) {
  .page {
    grid-template-columns: minmax(0, 1fr) 15%;
    max-width: none;
  }
}

@media (max-width: 1100px) {
  .page {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s6);
  }

  .aside {
    position: static;
    margin-top: 0;
  }
}

@media (max-width: 1000px) {
  .page {
    padding: var(--page-top) var(--s6) var(--s10);
  }
}
</style>
