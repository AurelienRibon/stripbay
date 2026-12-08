<script setup lang="ts">
import { ArrowDownToLine } from 'lucide-vue-next';
import { computed } from 'vue';
import { KEYS, keyTip } from '../composables/keyTip';
import { vTooltip } from '../composables/tooltip';
import { useAgentTicker } from './agentTicker';
import { foldAway, unfold } from './fold';
import TickerLines from './TickerLines.vue';

// The ticker at the bottom of the timeline, again in the card of the agent at work: the right column stays in view,
// so what the agent does shows from anywhere on the ticket. A click takes the owner down to the original, by the
// comment box, and follows from there. Only while the agent is in a turn, or runs a command in the background: idle or
// stopped on an error, the card says it already. It folds in and away, so the actions under it glide.
const TIP = keyTip([{ keys: [KEYS.cmd, KEYS.down], action: 'Go down to the latest, by the comment box' }]);

const { lines, goToEnd } = useAgentTicker();
const shown = computed(() => {
  const tone = lines.value.at(-1)?.tone;
  return tone === 'working' || tone === 'waiting' || tone === 'background';
});
</script>

<template>
  <Transition :css="false" @enter="unfold" @leave="foldAway">
    <button
      v-if="shown"
      type="button"
      class="card-ticker"
      aria-keyshortcuts="Meta+ArrowDown"
      v-tooltip="TIP"
      @click="goToEnd"
    >
      <TickerLines :lines="lines" />
      <ArrowDownToLine class="go" aria-hidden="true" />
    </button>
  </Transition>
</template>

<style scoped>
.card-ticker {
  --ticker-text: var(--text-sm);
  --ticker-past-text: var(--text-xs);
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: 8px;
  width: 100%;
  padding: 5px 8px 5px 9px;
  border: 0;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  text-align: left;
  cursor: pointer;
  transition: background-color 150ms var(--ease-out);
}

.card-ticker:hover {
  background: color-mix(in srgb, var(--ink) 7%, var(--surface));
}

/* By the step it runs now, at the bottom: down is where it goes on. */
.go {
  width: 14px;
  height: 14px;
  margin-bottom: 4px;
  color: var(--ink-4);
  transition:
    color 150ms var(--ease-out),
    transform 150ms var(--ease-out);
}

.card-ticker:hover .go {
  color: var(--ink-2);
  transform: translateY(2px);
}
</style>
