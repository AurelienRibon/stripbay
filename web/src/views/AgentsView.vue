<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue';
import type { Agent } from '../../../src/core/types';
import AgentRow from '../agents/AgentRow.vue';
import { GROUP_LABELS, GROUPS, standingOf } from '../agents/standing';
import StateMessage from '../components/StateMessage.vue';
import { isVisible, isVisibleSession } from '../composables/privacy';
import { useResource } from '../composables/resource';
import { usePageTitle } from '../composables/title';
import { fetchAgents } from '../lib/api';

// Every agent Docket knows on one page, to read at a glance: those that need the owner first, then those at
// work, those at rest and those that ended. A view only: nothing is done from here but opening a ticket.

// Sessions start, stop and change state without touching the database, so they are polled on top of live updates.
const POLL_MS = 10_000;

usePageTitle(() => 'Agents');

const agents = useResource(fetchAgents);
const poll = setInterval(() => void agents.reload(), POLL_MS);
onBeforeUnmount(() => clearInterval(poll));

const shown = computed(() =>
  (agents.data.value ?? []).filter(isShown).map((agent) => ({ agent, standing: standingOf(agent) })),
);
const groups = computed(() =>
  GROUPS.map((key) => ({ key, rows: shown.value.filter((row) => row.standing.group === key) })).filter(
    (group) => group.rows.length,
  ),
);
const breakdown = computed(() => {
  const running = shown.value.filter((row) => row.agent.live).length;
  const troubled = shown.value.filter((row) => row.standing.group === 'attention').length;
  const parts = [`${running} running`, troubled ? `${troubled} ${troubled === 1 ? 'needs' : 'need'} attention` : ''];
  return parts.filter(Boolean).join(', ');
});
</script>

<script lang="ts">
// While private apps are hidden, an agent shows only when all its tickets may, or the folder it runs in.
function isShown(agent: Agent): boolean {
  return agent.tickets.length ? agent.tickets.every(isVisible) : isVisibleSession(agent);
}
</script>

<template>
  <div class="page">
    <h1 class="heading">
      Agents
      <span v-if="shown.length" class="count num">{{ shown.length }}</span>
      <span v-if="shown.length" class="breakdown">{{ breakdown }}</span>
    </h1>

    <StateMessage v-if="agents.error.value && !agents.data.value" title="Could not load" tone="error">
      {{ agents.error.value }}
    </StateMessage>
    <div v-else-if="agents.loading.value" class="skeleton block" />
    <StateMessage v-else-if="!shown.length" title="No agent around">
      Every Claude Code session running on this machine shows up here, with its tickets, its branch and what it is
      doing. Launch one from a ticket to see it work.
    </StateMessage>

    <template v-else>
      <div class="panel">
        <table class="agents">
          <thead>
            <tr>
              <th scope="col" class="state">State</th>
              <th scope="col" class="who">Agent</th>
              <th scope="col">Tickets and last step</th>
              <th scope="col" class="where">Branch and folder</th>
              <th scope="col" class="active">Last seen</th>
            </tr>
          </thead>
          <tbody v-for="group in groups" :key="group.key">
            <tr :class="['group', group.key]">
              <!-- One cell a column that may hide, so the row always spans the columns in view. -->
              <th colspan="3" scope="rowgroup">
                {{ GROUP_LABELS[group.key] }}
                <span class="count num">{{ group.rows.length }}</span>
              </th>
              <td class="where" />
              <td class="active" />
            </tr>
            <AgentRow v-for="row in group.rows" :key="row.agent.sessionId" v-bind="row" />
          </tbody>
        </table>
      </div>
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

.panel {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.agents {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}

/* The widths of the columns, which a fixed table takes from its first row. */
.state {
  width: 176px;
}

.who {
  width: 22%;
}

.where {
  width: 19%;
}

.active {
  width: 100px;
}

th {
  text-align: left;
}

thead th {
  padding: 9px 0 8px 16px;
  overflow: hidden;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

thead th.active {
  padding-right: 16px;
  text-align: right;
}

.group > * {
  padding: 7px 16px;
  border-top: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 600;
}

.group.attention > * {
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

.foot {
  margin-top: var(--s3);
  color: var(--ink-3);
  font-size: var(--text-sm);
}

@media (max-width: 1240px) {
  .where {
    display: none;
  }
}

@media (max-width: 1000px) {
  .page {
    padding: var(--s6) var(--s6) var(--s10);
  }

  .state {
    width: 150px;
  }

  .active {
    display: none;
  }
}
</style>
