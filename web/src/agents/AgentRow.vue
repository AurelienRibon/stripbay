<script setup lang="ts">
import { Folder, GitBranch, Layers } from 'lucide-vue-next';
import { computed } from 'vue';
import { modelName } from '../../../src/core/agent-models';
import type { Agent } from '../../../src/core/types';
import { MS } from '../app/glide';
import AgentDot from '../components/AgentDot.vue';
import AppDot from '../components/AppDot.vue';
import ClaudeMark from '../components/ClaudeMark.vue';
import PrBadge from '../components/PrBadge.vue';
import RelTime from '../components/RelTime.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { appsByKey } from '../composables/apps';
import { vTooltip } from '../composables/tooltip';
import { contextColor, contextHint, effortLabel, modelTone } from '../lib/agent-setup';
import { baseName, formatTokens, pathTail } from '../lib/format';
import { CLOSED, KIND_META, STATUS_META, type Tone } from '../lib/meta';
import type { Standing } from './standing';

// An agent on one table row, two lines a cell: what it does and whether it hears the owner, who it is, what it
// thinks with and the size of its context, its tickets and the last step it journaled, where it works, when it
// last gave a sign of life.
// `landing`: it just changed group, or just came: the color it wears for a moment.
const props = defineProps<{ agent: Agent; standing: Standing; landing?: Tone }>();

const travel = `${MS.travel}ms`;
const held = `${MS.travel + MS.hold}ms`;

const TICKETS_SHOWN = 3;

const app = computed(() => (props.agent.app ? appsByKey.value.get(props.agent.app) : undefined));
const name = computed(() => props.agent.name ?? (baseName(props.agent.cwd) || props.agent.sessionId.slice(0, 8)));
const setup = computed(() => props.agent.live?.setup ?? null);
const context = computed(() => props.agent.live?.context ?? null);
const origin = computed(() => originOf(props.agent));
// The open tickets are its work; with none left, the last one it closed tells what it was there for.
const tickets = computed(() => {
  const open = props.agent.tickets.filter((ticket) => !CLOSED.has(ticket.status));
  return (open.length ? open : props.agent.tickets.slice(0, 1)).slice(0, TICKETS_SHOWN);
});
const others = computed(() => props.agent.tickets.filter((ticket) => !tickets.value.includes(ticket)));
const entry = computed(() => props.agent.lastEntry);
</script>

<script lang="ts">
interface Origin {
  label: string;
  hint: string;
}

// How the session was started, as far as Stripbay can tell. Nothing for one that ended and was not Stripbay's.
function originOf(agent: Agent): Origin | null {
  if (agent.launched) return { label: 'launched by Stripbay', hint: 'Started from a ticket, in the background' };
  if (agent.live?.jobId) return { label: 'background', hint: `Background session ${agent.live.jobId}` };
  return agent.live ? { label: 'terminal', hint: 'Started in a terminal' } : null;
}
</script>

<template>
  <div
    role="row"
    :class="['agent', standing.activity, { trouble: standing.trouble }, landing && ['landing', `tone-${landing}`]]"
  >
    <div role="cell" class="cell">
      <p class="activity" v-tooltip="standing.hint">
        <AgentDot v-if="standing.presence" :presence="standing.presence" />
        <span v-else class="gone" />
        <span>{{ standing.label }}</span>
      </p>
      <p v-if="standing.detail" class="detail" v-tooltip="standing.detail">{{ standing.detail }}</p>
    </div>

    <div role="cell" class="cell">
      <p class="line name" v-tooltip="`Session ${agent.sessionId}`">
        <AppDot v-if="app" :color="app.color" :size="8" v-tooltip="app.name" />
        <span class="truncate">{{ name }}</span>
      </p>
      <p v-if="setup || origin" class="line sub">
        <span v-if="setup" :class="['model', modelTone(setup.model)]" v-tooltip="setup.model">
          <ClaudeMark />{{ modelName(setup.model) }}
        </span>
        <span v-if="setup?.effort" class="effort">{{ effortLabel(setup.effort) }}</span>
        <span
          v-if="context !== null"
          class="context num"
          :style="{ color: contextColor(context) }"
          v-tooltip="contextHint(context)"
        >
          <Layers />{{ formatTokens(context) }}
        </span>
        <span v-if="origin" class="truncate" v-tooltip="origin.hint">{{ origin.label }}</span>
      </p>
    </div>

    <div role="cell" class="cell work">
      <p v-for="ticket in tickets" :key="ticket.id" class="line ticket">
        <span class="status" v-tooltip="STATUS_META[ticket.status].label">
          <StatusIcon :status="ticket.status" :size="13" />
        </span>
        <span class="id callsign">{{ ticket.id }}</span>
        <RouterLink :to="`/t/${ticket.id}`" class="title truncate">{{ ticket.title }}</RouterLink>
        <PrBadge :prs="ticket.prs" />
      </p>
      <p v-if="!agent.tickets.length" class="line sub none">No ticket</p>
      <p v-if="others.length" class="line sub" v-tooltip="others.map((ticket) => ticket.id).join(', ')">
        and {{ others.length }} closed
      </p>
      <p v-if="entry" class="line sub entry" v-tooltip="`Last journal entry, on ${entry.ticketId}`">
        <component :is="KIND_META[entry.kind].icon" :class="['kind', `tone-${KIND_META[entry.kind].tone}`]" />
        <span class="truncate">{{ entry.title }}</span>
        <RelTime :at="entry.createdAt" class="when" />
      </p>
    </div>

    <div role="cell" class="cell where">
      <p v-if="agent.branch" class="line mono" v-tooltip="`Branch ${agent.branch}`">
        <GitBranch /><span class="truncate">{{ agent.branch }}</span>
      </p>
      <p class="line mono" v-tooltip="agent.cwd">
        <Folder /><span class="truncate">{{ pathTail(agent.cwd) }}</span>
      </p>
    </div>

    <div role="cell" class="cell active"><RelTime :at="agent.activeAt" /></div>
  </div>
</template>

<style scoped>
/* A row of the grid of AgentsView.vue. Opaque, and a layer of its own: one that glides passes over the others. */
.agent {
  position: relative;
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  border-top: 1px solid var(--line);
  background: var(--surface);
  isolation: isolate;
}

/* Landing in another group, it wears the color of that group under its text: for the trip, a moment more for
   the eye to find it, then the color fades. */
.agent::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--tone-soft);
  box-shadow: inset 3px 0 0 var(--tone);
  opacity: 0;
}

/* Lifted for the trip: its shadow, a layer of its own whose opacity fades, so the gliding row is never repainted. */
.agent::after {
  content: '';
  position: absolute;
  inset: -1px 0 0;
  z-index: -1;
  box-shadow: var(--shadow-lg);
  opacity: 0;
}

.landing {
  z-index: 1;
}

.landing::before {
  animation: tint-out 2400ms ease-in v-bind(held) backwards;
}

.landing::after {
  animation: lift v-bind(travel) var(--ease-out);
}

@keyframes lift {
  from,
  80% {
    opacity: 1;
  }
}

@keyframes tint-out {
  from {
    opacity: 1;
  }
}

.cell {
  min-width: 0;
  padding: 11px 0 12px 16px;
}

.cell:last-child {
  padding-right: 16px;
}

p + p {
  margin-top: 3px;
}

.line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.activity {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ink-2);
  font-weight: 600;
}

.working .activity {
  color: var(--green);
}

.needs-you .activity {
  color: var(--amber);
}

.stalled .activity {
  color: var(--red);
}

.ended .activity {
  color: var(--ink-3);
  font-weight: 500;
}

.gone {
  flex: none;
  width: 7px;
  height: 7px;
  border: 1.5px solid var(--ink-4);
  border-radius: 50%;
}

/* An API error may run long: three lines of it, the rest on hover. */
.detail {
  display: -webkit-box;
  padding-left: 15px;
  overflow: hidden;
  color: var(--ink-3);
  font-size: var(--text-xs);
  line-height: 1.35;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.trouble .detail {
  color: var(--coral);
  font-weight: 500;
}

.trouble.needs-you .detail {
  color: var(--amber);
}

.trouble.stalled .detail {
  color: var(--red);
}

.name {
  font-weight: 600;
}

.ended .name {
  color: var(--ink-2);
  font-weight: 500;
}

.sub {
  gap: 6px;
  overflow: hidden;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.model {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  padding: 1px 7px 1px 6px;
  border-radius: var(--radius-sm);
  background: var(--tone-soft);
  color: var(--tone);
  font-weight: 600;
}

.model svg {
  flex: none;
  width: 10px;
  height: 10px;
}

.effort {
  flex: none;
  color: var(--ink-2);
}

/* The icon instead of the word, which the card spells out: the cell is narrow, and its origin needs the room. */
.context {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 3px;
  font-weight: 500;
}

.context svg {
  width: 11px;
  height: 11px;
}

.status {
  display: flex;
  flex: none;
}

.id {
  flex: none;
  color: var(--ink-3);
  font-weight: 500;
}

.title {
  font-weight: 500;
}

.title:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.none {
  min-height: 20px;
}

.entry {
  margin-top: 4px;
}

.kind {
  flex: none;
  width: 13px;
  height: 13px;
  color: var(--tone);
}

.when {
  flex: none;
}

.where {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.where .line {
  gap: 6px;
  min-height: 20px;
}

.where svg {
  flex: none;
  width: 12px;
  height: 12px;
  color: var(--ink-4);
}

.active {
  color: var(--ink-3);
  font-size: var(--text-sm);
  text-align: right;
}

@media (max-width: 1240px) {
  .where {
    display: none;
  }
}

@media (max-width: 1000px) {
  .active {
    display: none;
  }

  .work {
    padding-right: 16px;
  }
}
</style>
