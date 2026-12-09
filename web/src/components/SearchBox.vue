<script setup lang="ts">
import { Search } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { TicketSummary } from '../../../src/core/types';
import { appsByKey } from '../composables/apps';
import { isVisible } from '../composables/privacy';
import { fetchTickets } from '../lib/api';
import { CLOSED } from '../lib/meta';
import AppDot from './AppDot.vue';
import StatusIcon from './StatusIcon.vue';

// Global search by id, title or body. Results float over the page, anchored under the field (CSS anchor
// positioning keeps them there when the layout moves).
const LIMIT = 12;

const router = useRouter();
const query = ref('');
const focused = ref(false);
const matches = ref<TicketSummary[]>([]); // ranked, before hiding private apps
const searching = ref(false);
const active = ref(0);
const panel = ref<HTMLDivElement>();
const field = ref<HTMLInputElement>();
let latest = 0;
let searchedFor = ''; // the text `matches` answer
let debounce: ReturnType<typeof setTimeout> | undefined;

const visible = computed(() => focused.value && query.value.trim().length > 0);
const results = computed(() => matches.value.filter(isVisible).slice(0, LIMIT));

watch(query, (value) => {
  clearTimeout(debounce);
  active.value = 0;
  if (!value.trim()) {
    matches.value = [];
    searchedFor = '';
    return;
  }
  searching.value = true;
  debounce = setTimeout(() => void search(value.trim()), 120);
});

watch(visible, (show) => {
  if (show) panel.value?.showPopover();
  else panel.value?.hidePopover();
});

async function search(text: string): Promise<void> {
  const request = ++latest;
  try {
    const found = await fetchTickets({ search: text });
    if (request === latest) matches.value = rank(found, text);
  } catch {
    if (request === latest) matches.value = [];
  } finally {
    if (request === latest) {
      searchedFor = text;
      searching.value = false;
    }
  }
}

// Enter right after typing must not open a result of the previous text.
async function openActive(): Promise<void> {
  const text = query.value.trim();
  if (!text) return;
  if (searchedFor !== text) {
    clearTimeout(debounce);
    await search(text);
  }
  const ticket = results.value[active.value];
  if (ticket) openTicket(ticket);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    active.value = (active.value + step + results.value.length) % Math.max(results.value.length, 1);
  } else if (event.key === 'Enter' && query.value.trim() && !event.isComposing) {
    event.preventDefault(); // macOS beeps at a key the page left
    void openActive();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    query.value = '';
    field.value?.blur();
  }
}

function openTicket(ticket: TicketSummary): void {
  query.value = '';
  field.value?.blur();
  void router.push(`/t/${ticket.id}`);
}
</script>

<script lang="ts">
// The ticket whose id was typed first, then open tickets, then the most recently updated.
function rank(tickets: TicketSummary[], text: string): TicketSummary[] {
  const id = text.toUpperCase();
  return [...tickets].sort(
    (a, b) =>
      Number(b.id === id) - Number(a.id === id) ||
      Number(CLOSED.has(a.status)) - Number(CLOSED.has(b.status)) ||
      b.updatedAt.localeCompare(a.updatedAt),
  );
}
</script>

<template>
  <div class="search">
    <Search class="icon" />
    <input
      id="global-search"
      ref="field"
      v-model="query"
      class="input"
      type="search"
      placeholder="Search tickets"
      autocomplete="off"
      spellcheck="false"
      aria-label="Search tickets by id, title or description"
      data-no-ticket-ids
      @focus="focused = true"
      @blur="focused = false"
      @keydown="onKeydown"
    />
    <kbd v-if="!query">/</kbd>
  </div>
  <div ref="panel" popover="manual" class="results" role="listbox" @mousedown.prevent>
    <p v-if="!results.length" class="empty">{{ searching ? 'Searching…' : `No ticket matches “${query.trim()}”.` }}</p>
    <button
      v-for="(ticket, index) in results"
      :key="ticket.id"
      type="button"
      role="option"
      :aria-selected="index === active"
      :class="['result', { active: index === active }]"
      @mouseenter="active = index"
      @click="openTicket(ticket)"
    >
      <StatusIcon :status="ticket.status" />
      <span class="id callsign">{{ ticket.id }}</span>
      <span :class="['title', 'truncate', { closed: CLOSED.has(ticket.status) }]">{{ ticket.title }}</span>
      <span v-if="appsByKey.get(ticket.app)" class="app">
        <AppDot :color="appsByKey.get(ticket.app)?.color ?? ''" :size="7" />
        {{ appsByKey.get(ticket.app)?.name }}
      </span>
    </button>
  </div>
</template>

<style scoped>
.search {
  position: relative;
  display: flex;
  align-items: center;
  anchor-name: --global-search;
}

.icon {
  position: absolute;
  left: 9px;
  width: 15px;
  height: 15px;
  color: var(--ink-3);
  pointer-events: none;
}

.input {
  width: 100%;
  height: 32px;
  padding: 0 30px 0 31px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
  font-size: var(--text-md);
  transition:
    border-color 150ms var(--ease-out),
    box-shadow 150ms var(--ease-out);
}

.input::placeholder {
  color: var(--ink-3);
}

.input::-webkit-search-cancel-button {
  display: none;
}

.input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent);
}

kbd {
  position: absolute;
  right: 7px;
  pointer-events: none;
}

.results {
  position-anchor: --global-search;
  inset: auto;
  top: anchor(bottom);
  left: anchor(left);
  margin: 6px 0 0;
  width: min(520px, calc(100vw - 32px));
  max-height: min(480px, 70vh);
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-lg);
}

.empty {
  padding: 10px 10px;
  color: var(--ink-3);
}

.result {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  text-align: left;
  cursor: pointer;
}

.result.active {
  background: var(--surface-2);
}

.id {
  flex: none;
  color: var(--ink-3);
  font-weight: 500;
}

.title {
  flex: 1;
}

.title.closed {
  color: var(--ink-3);
}

.app {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  color: var(--ink-3);
  font-size: var(--text-sm);
}
</style>
