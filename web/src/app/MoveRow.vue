<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import type { OwnerMove } from '../../../src/core/types';
import ClaudeMark from '../components/ClaudeMark.vue';
import ClockTime from '../components/ClockTime.vue';
import RelTime from '../components/RelTime.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { vTooltip } from '../composables/tooltip';
import { STATUS_META } from '../lib/meta';
import { eventLocation } from '../ticket/eventAddress';
import { moveDetail, moveLabel, moveMark } from './moves';

// One thing the owner did on a ticket, on two lines whatever the move: what, with the start of his words or of
// what it was about (whole on hover), then the ticket and where it stands now. It opens the ticket on the entry
// that tells the move. A deleted ticket
// opens nothing: only its name is left. `today`: its time reads as an age, a time of day on the days before.
const props = defineProps<{ move: OwnerMove; today: boolean }>();

const mark = computed(() => moveMark(props.move));
const detail = computed(() => moveDetail(props.move));
const link = computed(() => {
  const { eventId, ticketId } = props.move;
  return eventId === null ? null : eventLocation({ id: eventId, ticketId });
});
// Where the ticket stands now, unless the mark of the move already shows it: the agent may have come back since.
const now = computed(() => {
  const { status, change } = props.move;
  return mark.value === 'status' && change?.to === status ? null : status;
});
</script>

<template>
  <component :is="link ? RouterLink : 'div'" v-bind="link ? { to: link } : {}" :class="['move', { gone: !link }]">
    <StatusIcon v-if="mark === 'status' && move.change" :status="move.change.to" class="mark" />
    <ClaudeMark v-else-if="mark === 'agent'" class="mark agent" />
    <component :is="mark.icon" v-else-if="typeof mark === 'object'" :class="['mark', `tone-${mark.tone}`]" />
    <span class="text">
      <span class="what">
        <span class="label">{{ moveLabel(move) }}</span>
        <span v-if="detail" :class="['detail', 'truncate', { said: move.words }]" v-tooltip="detail">{{ detail }}</span>
      </span>
      <span class="ticket">
        <StatusIcon v-if="now" :status="now" :size="12" v-tooltip="`${STATUS_META[now].label} now`" />
        <span class="num">{{ move.ticketId }}</span>
        <span class="truncate">{{ move.ticketTitle }}</span>
      </span>
    </span>
    <RelTime v-if="today" :at="move.at" class="when" />
    <ClockTime v-else :at="move.at" class="when" />
  </component>
</template>

<style scoped>
.move {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  gap: 10px;
  padding: 7px 8px;
  border-radius: var(--radius-sm);
  transition: background-color 120ms var(--ease-out);
}

a.move:hover {
  background: color-mix(in srgb, var(--ink) 4%, transparent);
}

.mark {
  width: 14px;
  height: 14px;
  margin-top: 2px;
  color: var(--tone);
}

.agent {
  color: var(--claude);
}

.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.what {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  font-size: var(--text-sm);
  line-height: 1.4;
}

.label {
  flex: none;
  color: var(--ink);
  font-weight: 500;
}

.detail {
  color: var(--ink-3);
}

/* His own words stand out from what Docket says of the move. */
.said {
  color: var(--ink-2);
}

.ticket {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.ticket .num {
  flex: none;
  font-weight: 500;
}

.when {
  padding-top: 2px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.gone .label,
.gone .ticket {
  color: var(--ink-3);
}
</style>
