<script setup lang="ts">
import { computed } from 'vue';
import { requestHeadline } from '../../../src/core/request-rules';
import type { ActivityItem } from '../../../src/core/types';
import AppDot from '../components/AppDot.vue';
import RelTime from '../components/RelTime.vue';
import { appsByKey } from '../composables/apps';
import { injectNonBreakingSpaces } from '../lib/format';
import { KIND_META } from '../lib/meta';
import { dayLabel, now } from '../lib/time';
import { eventLocation } from '../ticket/eventAddress';

// Journal entries across apps, newest first, grouped by day. Those of one app (`inApp`) need no app dot, and each
// opens its own entry on its ticket rather than the top of the ticket.
const props = defineProps<{ items: ActivityItem[]; inApp?: boolean }>();

const days = computed(() => {
  const groups: { label: string; items: ActivityItem[] }[] = [];
  for (const item of props.items) {
    const label = dayLabel(item.createdAt, now.value);
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
});
</script>

<template>
  <div class="feed">
    <section v-for="day in days" :key="day.label" class="day">
      <h3 class="day-label">{{ day.label }}</h3>
      <RouterLink
        v-for="item in day.items"
        :key="item.id"
        :to="inApp ? eventLocation(item) : `/t/${item.ticketId}`"
        class="entry"
      >
        <component :is="KIND_META[item.kind].icon" :class="['kind', `tone-${KIND_META[item.kind].tone}`]" />
        <span class="text">
          <span class="title">
            <span v-if="item.author === 'user'" class="you">You:</span>
            {{ injectNonBreakingSpaces(requestHeadline(item)) }}
          </span>
          <span class="ticket">
            <AppDot v-if="!inApp" :color="appsByKey.get(item.app)?.color ?? 'transparent'" :size="6" />
            <span class="num">{{ item.ticketId }}</span>
            <span class="truncate">{{ item.ticketTitle }}</span>
          </span>
        </span>
        <RelTime :at="item.createdAt" class="time" />
      </RouterLink>
    </section>
  </div>
</template>

<style scoped>
.day + .day {
  margin-top: var(--s4);
}

.day-label {
  margin: 0 0 4px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.entry {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  gap: 10px;
  padding: 7px 8px;
  margin: 0 -8px;
  border-radius: var(--radius-sm);
  transition: background-color 120ms var(--ease-out);
}

.entry:hover {
  background: color-mix(in srgb, var(--ink) 4%, transparent);
}

.kind {
  width: 14px;
  height: 14px;
  margin-top: 2px;
  color: var(--tone);
}

.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  font-size: var(--text-sm);
  line-height: 1.4;
  color: var(--ink);
}

.you {
  color: var(--ink-3);
  font-weight: 500;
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

.time {
  color: var(--ink-3);
  font-size: var(--text-xs);
  padding-top: 2px;
}
</style>
