<script setup lang="ts">
import { computed } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import AppDot from '../components/AppDot.vue';
import { appsByKey } from '../composables/apps';
import { vTooltip } from '../composables/tooltip';
import { now } from '../lib/time';
import { callKind, type Call, type CallKind } from './calls';

// Where things stand, in one look, before the lists: the day, a line that says what matters most, then three
// figures. What waits on the owner, where the tickets in agents' hands stand, what was closed today. It tells,
// and filters nothing.
const props = defineProps<{
  calls: Call[]; // what waits on the owner
  older: number; // how many of them fold for their age
  doing: TicketSummary[]; // tickets in progress
  doneToday: TicketSummary[];
}>();

const DOTS_SHOWN = 24;

const today = computed(() =>
  new Date(now.value).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
);
const counts = computed(() => {
  const count = (kind: CallKind) => props.calls.filter((call) => callKind(call) === kind).length;
  return {
    question: count('question'),
    request: count('request'),
    review: count('review'),
    unmerged: count('unmerged'),
  };
});
// What matters most: an agent stopped on the owner, then approved work that is stuck, then work to validate.
const verdict = computed(() => {
  const { question, request, review, unmerged } = counts.value;
  if (question + request) return 'Agents are waiting for your answer.';
  if (unmerged) return 'An approved pull request is stuck.';
  if (review) return 'Work is ready for your review.';
  return props.doing.length ? 'All clear. Your agents are at work.' : 'All quiet. Nothing waits on you.';
});
const breakdown = computed(() => {
  const { question, request, review, unmerged } = counts.value;
  return [
    plural(question, 'question'),
    plural(request, 'request'),
    review ? `${review} to review` : '',
    unmerged ? `${unmerged} not merged` : '',
  ].filter(Boolean);
});
const agents = computed(() => {
  const count = (state: AgentState) => props.doing.filter((ticket) => agentState(ticket) === state).length;
  return { working: count('working'), stalled: count('stalled'), prompting: count('prompting') };
});
const doneDots = computed(() => props.doneToday.slice(0, DOTS_SHOWN));
</script>

<script lang="ts">
// Where the agent of a ticket in progress stands, as its row says it: on a turn, stopped on an API error, stopped
// on a prompt in its terminal, or at rest.
type AgentState = 'working' | 'stalled' | 'prompting' | 'resting';

function agentState(ticket: TicketSummary): AgentState {
  const live = ticket.sessions[0]?.live;
  if (live?.apiError) return 'stalled';
  if (live?.status === 'waiting') return 'prompting';
  return live?.status === 'busy' ? 'working' : 'resting';
}

function plural(count: number, word: string): string {
  if (!count) return '';
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}
</script>

<template>
  <header class="situation">
    <div class="head">
      <p class="verdict">{{ verdict }}</p>
      <p class="day">{{ today }}</p>
    </div>

    <dl class="figures">
      <div class="figure">
        <dt>
          <span :class="['number num', { attention: calls.length }]">{{ calls.length }}</span>
          {{ calls.length === 1 ? 'needs you' : 'need you' }}
        </dt>
        <dd v-if="breakdown.length">{{ breakdown.join(', ') }}</dd>
        <dd v-else>No question, no review, nothing stuck</dd>
        <dd v-if="older" class="aside num">{{ older }} for more than 3 days</dd>
      </div>

      <div class="figure">
        <dt>
          <span :class="['number num', { live: agents.working }]">{{ doing.length }}</span>
          in progress
          <span v-if="agents.working" class="pulse" aria-hidden="true" />
        </dt>
        <dd v-if="agents.working" class="num">{{ plural(agents.working, 'agent') }} working right now</dd>
        <dd v-else>No agent working right now</dd>
        <dd v-if="agents.stalled" class="aside stalled num">{{ agents.stalled }} stopped on an error</dd>
        <dd v-if="agents.prompting" class="aside prompting num">{{ agents.prompting }} waiting at a prompt</dd>
      </div>

      <div class="figure">
        <dt>
          <span class="number num">{{ doneToday.length }}</span>
          done today
        </dt>
        <dd v-if="!doneToday.length">Nothing closed yet</dd>
        <dd v-else class="dots">
          <RouterLink
            v-for="ticket in doneDots"
            :key="ticket.id"
            :to="`/t/${ticket.id}`"
            class="dot"
            :aria-label="`${ticket.id}: ${ticket.title}`"
            v-tooltip="`${ticket.id} · ${ticket.title}`"
          >
            <AppDot :color="appsByKey.get(ticket.app)?.color ?? 'transparent'" :size="10" />
          </RouterLink>
          <span v-if="doneToday.length > doneDots.length" class="num">+{{ doneToday.length - doneDots.length }}</span>
        </dd>
      </div>
    </dl>
  </header>
</template>

<style scoped>
/* The verdict is the title of the page: its first line sits on the header line, the day at its end. */
.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--s4);
}

.verdict {
  font-size: var(--text-3xl);
  font-weight: var(--title-weight);
  line-height: var(--head-height);
  letter-spacing: var(--title-tracking);
  text-wrap: balance;
}

.day {
  flex: none;
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
}

.figures {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin: var(--s5) 0 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.figure {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: var(--s4) var(--s5);
}

.figure + .figure {
  border-left: 1px solid var(--line);
}

dt {
  display: flex;
  align-items: baseline;
  gap: 8px;
  color: var(--ink-2);
  font-weight: 600;
}

.number {
  color: var(--ink);
  font-size: 2rem;
  font-weight: 650;
  line-height: 1.1;
  letter-spacing: -0.02em;
}

.number.attention {
  color: var(--amber);
}

.number.live {
  color: var(--green);
}

dd {
  margin: 0;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.aside {
  font-weight: 500;
}

.stalled {
  color: var(--red);
}

.prompting {
  color: var(--amber);
}

/* Agents are at work right now: the figure breathes. */
.pulse {
  position: relative;
  align-self: center;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--green);
}

.pulse::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: var(--green);
  animation: ping 2.4s var(--ease-out) infinite;
}

@keyframes ping {
  from {
    transform: scale(1);
    opacity: 0.45;
  }
  70%,
  to {
    transform: scale(2.4);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pulse::before {
    animation: none;
  }
}

.dots {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  margin: 3px -3px 0;
}

.dot {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  transition: scale 120ms var(--ease-out);
}

.dot:hover,
.dot:focus-visible {
  scale: 1.35;
}

@media (max-width: 760px) {
  .figures {
    grid-template-columns: minmax(0, 1fr);
  }

  .figure + .figure {
    border-top: 1px solid var(--line);
    border-left: 0;
  }
}
</style>
