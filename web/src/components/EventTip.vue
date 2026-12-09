<script setup lang="ts">
import { User } from 'lucide-vue-next';
import { computed } from 'vue';
import { eventRef } from '../../../src/core/event-refs';
import type { Author } from '../../../src/core/types';
import { eventBriefs } from '../composables/briefs';
import { hidePrivate, visibleAppOfTicketId } from '../composables/privacy';
import { KIND_META } from '../lib/meta';
import { now, relativeTime } from '../lib/time';
import ClaudeMark from './ClaudeMark.vue';

// The tooltip of an event reference, laid out as the event is in its timeline (TimelineEntry): its marker, what it
// is, who wrote it and when, then what it says. Its ticket closes the first line. An event of a hidden private app
// shows none of it.
const props = defineProps<{ id: number }>();

const brief = computed(() => eventBriefs.get(props.id));
const hidden = computed(() => !!brief.value && hidePrivate.value && !visibleAppOfTicketId(brief.value.ticketId));
const kind = computed(() => (brief.value ? KIND_META[brief.value.kind] : null));
// A comment's marker says who wrote it rather than what it is, and so does its first line.
const comment = computed(() => brief.value?.kind === 'comment');
const byUser = computed(() => brief.value?.author === 'user');
const markerIcon = computed(() => {
  if (!comment.value) return kind.value?.icon;
  return byUser.value ? User : ClaudeMark;
});
</script>

<script lang="ts">
const AUTHORS: Record<Author, string> = { user: 'You', agent: 'Agent', stripbay: 'Stripbay' };
</script>

<template>
  <div :class="['event-tip', kind && `tone-${kind.tone}`]">
    <p v-if="hidden" class="faint">{{ eventRef(id) }}, of a hidden app</p>
    <div v-else-if="brief && kind" :class="['entry', { comment, 'by-agent': !byUser }]">
      <span class="marker" aria-hidden="true"><component :is="markerIcon" /></span>
      <p class="head">
        <span class="kind">{{ kind.label }}</span>
        <span class="author">{{ AUTHORS[brief.author] }}</span>
        <span class="num">{{ relativeTime(brief.createdAt, now) }}</span>
        <span class="ticket callsign">{{ brief.ticketId }}</span>
      </p>
      <p class="title">{{ brief.title }}</p>
    </div>
    <p v-else-if="brief === null" class="faint">No event {{ eventRef(id) }}</p>
    <p v-else class="faint">{{ eventRef(id) }}…</p>
  </div>
</template>

<style scoped>
/* The bubble is the page's ink, where the tones of the page fade: each is pulled toward the bubble's own text
   colour until it reads. Its texts are that colour, faded. */
.event-tip {
  --read: color-mix(in srgb, var(--tone) 55%, var(--canvas));
  padding: 3px 1px;
  white-space: normal;
}

p {
  margin: 0;
}

.entry {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr);
  gap: 2px 9px;
  padding: 2px 0;
}

.marker {
  grid-row: span 2;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--read) 20%, transparent);
  color: var(--read);
}

.marker svg {
  width: 12px;
  height: 12px;
  stroke-width: 2.2;
}

.head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 7px;
  padding-top: 2px;
  color: color-mix(in srgb, currentColor 62%, transparent);
}

.kind {
  color: var(--read);
  font-weight: 600;
}

.ticket {
  margin-left: auto;
  padding-left: 6px;
}

/* A comment typed as one long line stays a tooltip. */
.title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  overflow: hidden;
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.35;
  text-wrap: pretty;
}

.comment .kind {
  display: none;
}

/* Its words are prose, not a title. */
.comment .title {
  font-weight: 500;
}

.comment .author {
  color: var(--canvas);
  font-weight: 600;
}

.comment .marker {
  background: var(--canvas);
  color: var(--ink);
}

.comment.by-agent .marker {
  --read: color-mix(in srgb, var(--claude) 55%, var(--canvas));
  background: color-mix(in srgb, var(--read) 20%, transparent);
  color: var(--read);
}

.faint {
  color: color-mix(in srgb, currentColor 60%, transparent);
}
</style>
