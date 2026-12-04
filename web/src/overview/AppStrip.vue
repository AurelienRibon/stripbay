<script setup lang="ts">
import { computed } from 'vue';
import type { AppWithCounts } from '../../../src/core/types';
import AppDot from '../components/AppDot.vue';

// What goes on in each app, across the top of the page: how many calls wait on the owner there, how many tickets
// are in an agent's hands, its dot pinging while one works on a turn. A tile narrows the whole page to its app,
// the first one shows them all again.
export interface AppTile {
  app: AppWithCounts;
  waiting: number; // calls for the owner
  doing: number; // tickets in progress
}

const props = defineProps<{ tiles: AppTile[] }>();
const selected = defineModel<string | null>({ required: true }); // App.key

const total = computed(() => ({
  waiting: props.tiles.reduce((sum, tile) => sum + tile.waiting, 0),
  doing: props.tiles.reduce((sum, tile) => sum + tile.doing, 0),
}));
</script>

<template>
  <nav class="strip" aria-label="Apps">
    <button type="button" :class="['tile', 'all', { on: selected === null }]" @click="selected = null">
      <span class="name">All apps</span>
      <span class="facts">
        <span :class="['waiting num', { none: !total.waiting }]">{{ total.waiting }} need you</span>
        <span class="num">{{ total.doing }} in progress</span>
      </span>
    </button>
    <button
      v-for="{ app, waiting, doing } in tiles"
      :key="app.key"
      type="button"
      :class="['tile', { on: selected === app.key }]"
      :style="{ '--app': app.color }"
      :aria-pressed="selected === app.key"
      @click="selected = selected === app.key ? null : app.key"
    >
      <span class="name">
        <AppDot :color="app.color" :size="16" :working="app.working" />
        <span class="truncate">{{ app.name }}</span>
      </span>
      <span class="facts">
        <span v-if="waiting" class="waiting num">{{ waiting }} need you</span>
        <span v-if="doing" class="num">{{ doing }} in progress</span>
      </span>
    </button>
  </nav>
</template>

<style scoped>
.strip {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: var(--s2);
}

.tile {
  --app: var(--ink);
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 10px 14px 11px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  text-align: left;
  cursor: pointer;
  transition:
    border-color 150ms var(--ease-out),
    background-color 150ms var(--ease-out);
}

.tile:hover {
  border-color: var(--line-strong);
}

.tile.on {
  border-color: color-mix(in srgb, var(--app) 65%, var(--line));
  background: color-mix(in srgb, var(--app) 7%, var(--surface));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--app) 65%, var(--line));
}

.tile.all.on {
  background: var(--surface);
}

.name {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: var(--text-lg);
  font-weight: 600;
}

.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 0 10px;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.waiting {
  color: var(--amber);
  font-weight: 600;
}

.waiting.none {
  color: var(--ink-3);
  font-weight: 400;
}
</style>
