<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next';
import type { JournalEntry } from '../../../src/core/types';
import AppDot from '../components/AppDot.vue';
import CopyButton from '../components/CopyButton.vue';
import { appOfTicketId } from '../composables/apps';
import { vTooltip } from '../composables/tooltip';
import { absoluteTime } from '../lib/time';
import { clockSeconds } from './lines';

// One entry of Stripbay's journal on a line: its time, its source, what happened, the ticket. A click unfolds what
// the tools said, to read or copy.
defineProps<{ entry: JournalEntry; open: boolean; linked?: boolean }>();
defineEmits<{ toggle: [] }>();
</script>

<template>
  <div :id="`journal-${entry.id}`" :class="['row', entry.kind, { open, linked }]">
    <button type="button" class="line" :aria-expanded="open" @click="$emit('toggle')">
      <time class="time num" :datetime="entry.at" v-tooltip="absoluteTime(entry.at)">{{ clockSeconds(entry.at) }}</time>
      <span class="source" :data-source="entry.source">{{ entry.source }}</span>
      <span class="title truncate">
        {{ entry.title }}
        <span v-if="entry.count > 1" class="count num" v-tooltip="`Since ${absoluteTime(entry.firstAt)}`">
          x{{ entry.count }}
        </span>
      </span>
      <span class="ticket num">{{ entry.ticketId ?? '' }}</span>
      <ChevronRight class="chevron" />
    </button>
    <div v-if="open" class="detail">
      <p class="meta">
        <span class="num">#{{ entry.id }}</span>
        <span>{{ entry.kind === 'problem' ? 'Problem' : 'Action' }}</span>
        <span v-if="entry.count > 1">{{ entry.count }} times since {{ clockSeconds(entry.firstAt) }}</span>
        <RouterLink v-if="entry.ticketId" :to="`/t/${entry.ticketId}`" class="ticket-link">
          <AppDot :color="appOfTicketId(entry.ticketId)?.color ?? 'transparent'" :size="6" />
          <span class="num">{{ entry.ticketId }}</span>
          <span class="truncate">{{ entry.ticketTitle }}</span>
        </RouterLink>
      </p>
      <template v-if="entry.detail">
        <pre class="output">{{ entry.detail }}</pre>
        <CopyButton :text="entry.detail" label="Copy output" hint="Copy what the tools said" class="copy" />
      </template>
      <p v-else class="nothing">Nothing more to say than the title.</p>
    </div>
  </div>
</template>

<style scoped>
.row {
  border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}

.row:last-child {
  border-bottom: 0;
}

/* The entry the address names, from the toast of a failure. */
.row.linked {
  background: color-mix(in srgb, var(--accent-soft) 60%, transparent);
}

.line {
  display: grid;
  grid-template-columns: 64px 72px minmax(0, 1fr) auto 14px;
  gap: var(--s3);
  align-items: center;
  width: 100%;
  min-height: 34px;
  padding: 0 var(--s4);
  border: 0;
  background: none;
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.line:hover {
  background: color-mix(in srgb, var(--ink) 3%, transparent);
}

.problem .line {
  box-shadow: inset 3px 0 0 var(--red);
}

.time {
  color: var(--ink-4);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
}

.source {
  color: var(--ink-3);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  font-weight: 500;
}

/* A color per source, shared by the ones that work together. Red stays for problems. */
.source[data-source='server'] {
  color: var(--ink-2);
}
.source[data-source='update'],
.source[data-source='checkouts'] {
  color: var(--teal);
}
.source[data-source='prs'] {
  color: var(--blue);
}
.source[data-source='tidy'],
.source[data-source='cleanup'] {
  color: var(--green);
}
.source[data-source='agents'] {
  color: var(--claude);
}
.source[data-source='rewrite'],
.source[data-source='explain'],
.source[data-source='conclude'] {
  color: var(--violet);
}
.source[data-source='notify'] {
  color: var(--amber);
}

.title {
  font-size: var(--text-sm);
}

.problem .time,
.problem .title {
  color: var(--red);
}

.count {
  margin-left: 4px;
  padding: 0 6px;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 12%, transparent);
  font-size: 11px;
  font-weight: 600;
}

.ticket {
  color: var(--ink-3);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  white-space: nowrap;
}

.chevron {
  width: 14px;
  height: 14px;
  color: var(--ink-4);
  transition: transform 150ms var(--ease-out);
}

.open .chevron {
  transform: rotate(90deg);
  color: var(--ink-2);
}

.detail {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--s2);
  padding: var(--s1) var(--s4) var(--s4) calc(var(--s4) + 64px + var(--s3));
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3);
  margin: 0;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.meta > span {
  white-space: nowrap;
}

/* Only the ticket's title gives way to the width, its id stays whole. */
.ticket-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 420px;
  color: var(--ink-2);
}

.ticket-link .num {
  flex: none;
  white-space: nowrap;
}

.ticket-link:hover {
  color: var(--ink);
}

.output {
  align-self: stretch;
  max-height: 420px;
  margin: 0;
  padding: var(--s3) var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--ink-2);
  font: 12px/1.6 var(--font-mono);
  white-space: pre-wrap;
  word-break: break-word;
  overflow: auto;
}

.nothing {
  margin: 0;
  color: var(--ink-4);
  font-size: var(--text-sm);
}
</style>
