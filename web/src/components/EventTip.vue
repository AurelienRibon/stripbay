<script setup lang="ts">
import { computed } from 'vue';
import { eventRef } from '../../../src/core/event-refs';
import type { Author } from '../../../src/core/types';
import { eventBriefs } from '../composables/briefs';
import { hidePrivate, visibleAppOfTicketId } from '../composables/privacy';
import { KIND_META } from '../lib/meta';
import { clockTime, shortDate } from '../lib/time';

// The tooltip of an event reference: what the event says, then what it is, on which ticket, who wrote it and when.
// An event of a hidden private app shows none of it.
const props = defineProps<{ id: number }>();

const brief = computed(() => eventBriefs.get(props.id));
const hidden = computed(() => !!brief.value && hidePrivate.value && !visibleAppOfTicketId(brief.value.ticketId));
const kind = computed(() => (brief.value ? KIND_META[brief.value.kind] : null));
const written = computed(() => {
  if (!brief.value) return '';
  return `${AUTHORS[brief.value.author]}, ${shortDate(brief.value.createdAt)} ${clockTime(brief.value.createdAt)}`;
});
</script>

<script lang="ts">
const AUTHORS: Record<Author, string> = { user: 'You', agent: 'Agent', docket: 'Docket' };
</script>

<template>
  <div class="event-tip">
    <p v-if="hidden" class="faint">{{ eventRef(id) }}, of a hidden app</p>
    <template v-else-if="brief && kind">
      <p class="title">
        <span class="clamped">{{ brief.title }}</span>
      </p>
      <p class="facts">
        <span class="fact"><component :is="kind.icon" :size="12" />{{ kind.label }}</span>
        <span>{{ brief.ticketId }}</span>
        <span>{{ written }}</span>
      </p>
    </template>
    <p v-else-if="brief === null" class="faint">No event {{ eventRef(id) }}</p>
    <p v-else class="faint">{{ eventRef(id) }}…</p>
  </div>
</template>

<style scoped>
/* Same bubble as a ticket's (TicketTip): the page's ink, faded, rather than inks of the page. */
.event-tip {
  display: grid;
  gap: 3px;
  padding: 3px 1px;
  white-space: normal;
}

p {
  margin: 0;
}

.title {
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.35;
  text-wrap: pretty;
  padding-bottom: 5px;
  margin-bottom: 2px;
  border-bottom: 1px solid color-mix(in srgb, currentColor 18%, transparent);
}

/* A comment typed as one long line stays a tooltip. */
.clamped {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  overflow: hidden;
}

.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
  color: color-mix(in srgb, currentColor 72%, transparent);
}

.fact {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.faint {
  color: color-mix(in srgb, currentColor 60%, transparent);
}
</style>
