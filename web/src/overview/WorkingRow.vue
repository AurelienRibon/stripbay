<script setup lang="ts">
import { computed } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import AgentDot from '../components/AgentDot.vue';
import AppDot from '../components/AppDot.vue';
import RaisedHand from '../components/RaisedHand.vue';
import RelTime from '../components/RelTime.vue';
import { appsByKey } from '../composables/apps';
import { vTooltip } from '../composables/tooltip';
import { liveStatus } from '../lib/live-status';
import { KIND_META } from '../lib/meta';
import { sessionPresence } from '../lib/presence';
import { sessionLabel } from '../ticket/sessions';

// A ticket in `doing`, in two lines that fit a narrow column: the ticket, with a raised hand when its agent made
// a request the owner has not handled, then whether its session still runs and hears the owner, and the last
// step it logged.
const props = defineProps<{ ticket: TicketSummary }>();

const app = computed(() => appsByKey.value.get(props.ticket.app));
const session = computed(() => props.ticket.sessions[0] ?? null);
const presence = computed(() => (session.value ? sessionPresence(session.value) : null));
</script>

<template>
  <div class="row">
    <div class="line">
      <AppDot v-if="app" :color="app.color" :size="8" />
      <span class="id num">{{ ticket.id }}</span>
      <RouterLink :to="`/t/${ticket.id}`" class="title truncate" data-nav>{{ ticket.title }}</RouterLink>
      <RaisedHand v-if="ticket.openRequests" class="hand" />
    </div>
    <div class="line last">
      <span v-if="session" :class="['session', { gone: !session.live }]" v-tooltip="sessionLabel(session)">
        <AgentDot v-if="presence" :presence="presence" />
        <span
          v-if="session.live"
          :class="['session-status', { stalled: session.live.apiError }]"
          v-tooltip="liveStatus(session.live).hint"
        >
          {{ liveStatus(session.live).label }}
        </span>
        <span v-else class="session-status">ended</span>
      </span>
      <template v-if="ticket.lastEvent">
        <component
          :is="KIND_META[ticket.lastEvent.kind].icon"
          :class="['kind', `tone-${KIND_META[ticket.lastEvent.kind].tone}`]"
        />
        <span class="truncate">{{ ticket.lastEvent.title }}</span>
        <RelTime :at="ticket.lastEvent.createdAt" class="time" />
      </template>
      <template v-else>
        <span class="truncate">Nothing logged yet</span>
        <RelTime :at="ticket.updatedAt" class="time" />
      </template>
    </div>
  </div>
</template>

<style scoped>
.row {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 11px 16px 12px;
}

.row + .row {
  border-top: 1px solid var(--line);
}

.row:has(.title:focus-visible) {
  background: var(--accent-soft);
}

.line {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.id {
  flex: none;
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
}

.title {
  flex: 1;
  font-weight: 600;
}

.title:focus-visible {
  outline: none;
}

.title::after {
  content: '';
  position: absolute;
  inset: 0;
}

.hand {
  width: 14px;
  height: 14px;
  color: var(--amber);
}

.session {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 7px;
  font-weight: 500;
}

.session-status {
  color: var(--green);
}

.gone .session-status {
  color: var(--ink-3);
}

.session-status.stalled {
  color: var(--red);
}

.last {
  gap: 7px;
  padding-left: 18px;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.last .time {
  padding-left: 3px;
}

.kind {
  flex: none;
  width: 13px;
  height: 13px;
  color: var(--tone);
}

.time {
  flex: none;
  margin-left: auto;
}
</style>
