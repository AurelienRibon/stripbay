<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue';
import type { Agent } from '../../../src/core/types';
import AgentRow from '../agents/AgentRow.vue';
import { useLandings } from '../agents/landings';
import { compareAgents, GROUP_LABELS, GROUPS, standingOf, type Group, type Standing } from '../agents/standing';
import { MS } from '../app/glide';
import StateMessage from '../components/StateMessage.vue';
import { isVisible, isVisibleSession } from '../composables/privacy';
import { useResource } from '../composables/resource';
import { usePageTitle } from '../composables/title';
import { fetchAgents } from '../lib/api';

// Every agent Docket knows on one page, to read at a glance: those that need the owner first, then those at
// work, those at rest and those that ended. A view only: nothing is done from here but opening a ticket.
// An agent keeps its place while it stays in its group; when it changes group it glides to its new place, as a
// ticket does in its list, so the eye can follow it.

// Sessions start, stop and change state without touching the database, so they are polled on top of live updates.
const POLL_MS = 10_000;
const travel = `${MS.travel}ms`;
const arrive = `${MS.arrive}ms`;

usePageTitle(() => 'Agents');

const agents = useResource(fetchAgents);
const poll = setInterval(() => void agents.reload(), POLL_MS);
onBeforeUnmount(() => clearInterval(poll));

const rows = computed<Row[]>(() =>
  (agents.data.value ?? [])
    .filter(isShown)
    .sort(compareAgents)
    .map((agent) => ({ agent, standing: standingOf(agent) })),
);
// The headings and the rows as one list of lines: a row that changes group only changes place in it.
const lines = computed<Line[]>(() =>
  GROUPS.flatMap((group) => {
    const members = rows.value.filter((row) => row.standing.group === group);
    return members.length ? [{ group, count: members.length }, ...members] : [];
  }),
);
const landings = useLandings(() => new Map(rows.value.map((row) => [row.agent.sessionId, row.standing.group])));
const breakdown = computed(() => {
  const running = rows.value.filter((row) => row.agent.live).length;
  const troubled = rows.value.filter((row) => row.standing.group === 'attention').length;
  const parts = [`${running} running`, troubled ? `${troubled} ${troubled === 1 ? 'needs' : 'need'} attention` : ''];
  return parts.filter(Boolean).join(', ');
});
</script>

<script lang="ts">
interface Row {
  agent: Agent;
  standing: Standing;
}

interface Heading {
  group: Group;
  count: number;
}

type Line = Row | Heading;

// While private apps are hidden, an agent shows only when all its tickets may, or the folder it runs in.
function isShown(agent: Agent): boolean {
  return agent.tickets.length ? agent.tickets.every(isVisible) : isVisibleSession(agent);
}

function lineKey(line: Line): string {
  return 'agent' in line ? line.agent.sessionId : `group ${line.group}`;
}
</script>

<template>
  <div class="page">
    <h1 class="heading">
      Agents
      <span v-if="rows.length" class="count num">{{ rows.length }}</span>
      <span v-if="rows.length" class="breakdown">{{ breakdown }}</span>
    </h1>

    <StateMessage v-if="agents.error.value && !agents.data.value" title="Could not load" tone="error">
      {{ agents.error.value }}
    </StateMessage>
    <div v-else-if="agents.loading.value" class="skeleton block" />
    <StateMessage v-else-if="!rows.length" title="No agent around">
      Every Claude Code session running on this machine shows up here, with its tickets, its branch and what it is
      doing. Launch one from a ticket to see it work.
    </StateMessage>

    <template v-else>
      <TransitionGroup tag="div" name="glide" class="agents" role="table">
        <div key="head" class="head" role="row">
          <span role="columnheader">State</span>
          <span role="columnheader">Agent</span>
          <span role="columnheader">Tickets and last step</span>
          <span role="columnheader" class="where">Branch and folder</span>
          <span role="columnheader" class="active">Last seen</span>
        </div>
        <template v-for="line in lines" :key="lineKey(line)">
          <AgentRow v-if="'agent' in line" v-bind="line" :landing="landings.get(line.agent.sessionId)" />
          <div v-else :class="['group', line.group]" role="row">
            <span role="rowheader">
              {{ GROUP_LABELS[line.group] }}
              <span class="count num">{{ line.count }}</span>
            </span>
          </div>
        </template>
      </TransitionGroup>
      <p class="foot">An agent that ended stays here for a day, and for as long as it holds a ticket in Doing.</p>
    </template>
  </div>
</template>

<style scoped>
.page {
  max-width: 1560px;
  padding: var(--s8) var(--s10) var(--s12);
}

.heading {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: var(--s4);
  font-size: var(--text-2xl);
  letter-spacing: -0.01em;
}

.count {
  padding: 1px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 600;
  letter-spacing: 0;
}

.breakdown {
  color: var(--ink-3);
  font-size: var(--text-md);
  font-weight: 500;
  letter-spacing: 0;
}

.block {
  height: 320px;
  border-radius: var(--radius-md);
}

/* A table drawn as a grid: its lines are the rows of the grid and take its columns (subgrid), so each can
   glide on its own. */
.agents {
  display: grid;
  grid-template-columns: 176px minmax(0, 22fr) minmax(0, 34fr) minmax(0, 19fr) 100px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.head,
.group {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
}

.head > * {
  padding: 9px 0 8px 16px;
  overflow: hidden;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.head > .active {
  padding-right: 16px;
  text-align: right;
}

.group {
  position: relative;
  border-top: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 600;
}

.group > * {
  grid-column: 1 / -1;
  padding: 7px 16px;
}

.group.attention {
  background: var(--amber-soft);
  color: var(--amber);
}

.group .count {
  margin-left: 4px;
  background: none;
  padding: 0;
  color: inherit;
  font-weight: 500;
  opacity: 0.75;
}

/* A line that changes place glides there, the lines it passes make way; a new one fades in. */
.glide-move {
  transition: transform v-bind(travel) cubic-bezier(0.45, 0, 0.2, 1);
}

.glide-enter-active {
  transition: opacity v-bind(arrive) var(--ease-out);
}

.glide-enter-from {
  opacity: 0;
}

.foot {
  margin-top: var(--s3);
  color: var(--ink-3);
  font-size: var(--text-sm);
}

@media (max-width: 1240px) {
  .agents {
    grid-template-columns: 176px minmax(0, 2fr) minmax(0, 5fr) 100px;
  }

  .where {
    display: none;
  }
}

@media (max-width: 1000px) {
  .page {
    padding: var(--s6) var(--s6) var(--s10);
  }

  .agents {
    grid-template-columns: 150px minmax(0, 2fr) minmax(0, 5fr);
  }

  .active {
    display: none;
  }
}
</style>
