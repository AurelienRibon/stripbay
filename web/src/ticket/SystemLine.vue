<script setup lang="ts">
import { ArrowRight } from 'lucide-vue-next';
import { computed } from 'vue';
import { splitNewsBody } from '../../../src/core/pr-rules';
import { parseStatusChange } from '../../../src/core/status-rules';
import { parseTagChange } from '../../../src/core/tag-rules';
import type { TicketEvent } from '../../../src/core/types';
import RelTime from '../components/RelTime.vue';
import StatusIcon from '../components/StatusIcon.vue';
import TagChip from '../components/TagChip.vue';
import { appOfTicketId, tagColor } from '../composables/apps';
import { prTipOf } from '../composables/prTip';
import { vTooltip } from '../composables/tooltip';
import { injectNonBreakingSpaces } from '../lib/format';
import { STATUS_META } from '../lib/meta';
import ClampedNote from './ClampedNote.vue';

// An automatic event (created, claimed, status or tags change) as a small muted line on the spine.
const props = defineProps<{ event: TicketEvent }>();

const change = computed(() => parseStatusChange(props.event.title));
const tagChange = computed(() => parseTagChange(props.event.title));
const app = computed(() => appOfTicketId(props.event.ticketId));
// Stripbay's own events (a pull request merged, or not) name nobody.
const who = computed(() => ({ user: 'by you', agent: 'by an agent', stripbay: '' })[props.event.author]);
// What Stripbay journals of a pull request opens with its link: the title takes it, the words written there follow.
const news = computed(() => splitNewsBody(props.event.body));
const prTip = computed(() => prTipOf(news.value.url));
</script>

<script lang="ts">
// Session ids are UUIDs: their first block is enough to tell them apart.
function shortIds(text: string): string {
  return text.replace(/\b([0-9a-f]{8})(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/g, '$1');
}
</script>

<template>
  <li class="system">
    <span class="dot" aria-hidden="true" />
    <span class="text">
      <template v-if="change">
        <span class="status"><StatusIcon :status="change.from" :size="12" />{{ STATUS_META[change.from].label }}</span>
        <ArrowRight class="arrow" />
        <span class="status"><StatusIcon :status="change.to" :size="12" />{{ STATUS_META[change.to].label }}</span>
        <span v-if="change.approved" class="approved" v-tooltip="'Approved, and back to its agent to continue'"
          >approved</span
        >
        <span v-if="change.prsLeftOpen" class="left-open" v-tooltip="'Closed without merging its pull request'"
          >PR left open</span
        >
        <span class="by">{{ who }}</span>
      </template>
      <template v-else-if="tagChange">
        Tags
        <span v-if="!tagChange.before.length" class="none">none</span>
        <TagChip v-for="tag in tagChange.before" :key="tag" :name="tag" :color="tagColor(app, tag)" />
        <ArrowRight class="arrow" />
        <span v-if="!tagChange.after.length" class="none">none</span>
        <TagChip v-for="tag in tagChange.after" :key="tag" :name="tag" :color="tagColor(app, tag)" />
        <span class="by">{{ who }}</span>
      </template>
      <template v-else>
        <a
          v-if="news.url"
          v-tooltip="prTip"
          :href="news.url"
          target="_blank"
          rel="noopener noreferrer"
          class="linked"
          >{{ event.title }}</a
        >
        <template v-else>{{ shortIds(event.title) }}</template>
        <span v-if="who" class="by">{{ who }}</span>
      </template>
      <RelTime :at="event.createdAt" class="time" />
      <ClampedNote v-if="news.text" class="note" :text="injectNonBreakingSpaces(news.text)" />
    </span>
  </li>
</template>

<style scoped>
.system {
  position: relative;
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr);
  gap: 14px;
  padding-bottom: var(--s4);
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.system::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 12.5px;
  width: 1px;
  background: var(--line);
}

.dot {
  position: relative;
  z-index: 1;
  justify-self: center;
  width: 7px;
  height: 7px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--canvas);
  box-shadow:
    0 0 0 1.5px var(--line-strong),
    0 0 0 4px var(--canvas);
}

.text {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: 6px;
  row-gap: 2px;
}

.status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--ink-2);
  font-weight: 500;
}

.arrow {
  width: 12px;
  height: 12px;
}

.approved {
  color: var(--blue);
  font-weight: 500;
}

.left-open {
  color: var(--ink-2);
  font-weight: 500;
}

.none {
  font-style: italic;
}

.linked {
  color: var(--ink-2);
  font-weight: 500;
}

.linked:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.note {
  flex-basis: 100%;
  color: var(--ink-3);
  font-style: italic;
  white-space: pre-line; /* a review keeps its lines: its words, then each thread */
}

.time {
  margin-left: 6px;
}
</style>
