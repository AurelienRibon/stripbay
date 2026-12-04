<script setup lang="ts">
import { ArrowDownToLine } from 'lucide-vue-next';
import { vTooltip } from '../composables/tooltip';
import { useFollowEnd } from './follow';

// Where the ticket ends, from its header. Away from the end, a button takes the owner down to its latest entries
// and the comment box (⌘↓ does the same natively, the button teaches it, as Back teaches Esc). At the very end,
// Live says the page follows what comes in, until the owner scrolls up. Both wait for the page to be `whole`.
const props = defineProps<{ whole: boolean }>();
const { near, following, goToEnd } = useFollowEnd(() => props.whole);
defineExpose({ goToEnd });
</script>

<template>
  <div class="latest-control">
    <button
      type="button"
      :class="['btn btn-sm btn-ghost latest', { away: near || following }]"
      aria-keyshortcuts="Meta+ArrowDown"
      @click="goToEnd"
    >
      <ArrowDownToLine />
      Latest
      <kbd>⌘↓</kbd>
    </button>
    <span
      :class="['live', { away: !following }]"
      v-tooltip="'Following the latest: what comes in scrolls into view. Scroll up to stop.'"
    >
      <span class="dot" />
      Live
    </span>
  </div>
</template>

<style scoped>
/* The button and Live take turns in the same spot. */
.latest-control {
  display: grid;
  align-items: center;
  justify-items: end;
}

.latest-control > * {
  grid-area: 1 / 1;
}

/* Quieter than Back, its mirror on the other end of the line. */
.latest {
  padding-right: 4px;
  color: var(--ink-3);
  transition:
    background-color 150ms var(--ease-out),
    color 150ms var(--ease-out),
    opacity 0.2s var(--ease-out),
    visibility 0.2s;
}

.latest:hover {
  color: var(--ink);
}

.live {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 0 8px;
  color: var(--ink-3);
  font-size: var(--text-sm);
  transition:
    opacity 0.2s var(--ease-out),
    visibility 0.2s;
}

.dot {
  position: relative;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
}

.dot::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: var(--accent);
  animation: breathe 1.8s var(--ease-out) infinite;
}

@keyframes breathe {
  from {
    transform: scale(1);
    opacity: 0.6;
  }
  to {
    transform: scale(2.6);
    opacity: 0;
  }
}

/* Hidden, it leaves the tab order too once faded. */
.away {
  opacity: 0;
  visibility: hidden;
}
</style>
