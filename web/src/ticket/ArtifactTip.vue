<script setup lang="ts">
import { ref } from 'vue';
import PrTip from '../components/PrTip.vue';
import { hideTooltip } from '../composables/tooltip';
import { injectNonBreakingSpaces } from '../lib/format';
import type { TipAction } from './artifactTip';

// The tooltip of an artifact or a pin (artifactTip.ts): its title, or what GitHub says of a pull request, then its
// actions, one under the other. Each one closes the bubble once done, as a menu would. The note goes under the
// title: the name a renamed pin came with.
defineProps<{ title: string; note?: string; prUrl?: string; actions: TipAction[] }>();

const running = ref(false);

async function run(action: TipAction): Promise<void> {
  running.value = true;
  await action.run?.();
  running.value = false;
  hideTooltip();
}
</script>

<template>
  <div class="artifact-tip">
    <PrTip v-if="prUrl" :url="prUrl" class="head" />
    <p v-else class="head title">{{ injectNonBreakingSpaces(title) }}</p>
    <p v-if="note" class="head note">{{ injectNonBreakingSpaces(note) }}</p>
    <ul class="actions">
      <li v-for="action in actions" :key="action.label">
        <a
          v-if="action.href"
          :href="action.href"
          :target="action.download ? undefined : '_blank'"
          rel="noopener noreferrer"
          :download="action.download"
          class="action"
          @click="hideTooltip()"
        >
          <component :is="action.icon" />
          {{ action.label }}
        </a>
        <button v-else type="button" class="action" :disabled="running" @click="run(action)">
          <component :is="action.icon" />
          {{ action.label }}
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.artifact-tip {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 176px;
}

.head {
  margin: 0;
  padding: 2px 6px 0;
}

.title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.note {
  display: -webkit-box;
  margin-top: -2px;
  padding-top: 0;
  color: color-mix(in srgb, currentColor 60%, transparent);
  font-size: var(--text-xs);
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.actions {
  margin: 0;
  padding: 4px 0 0;
  border-top: 1px solid color-mix(in srgb, var(--canvas) 18%, transparent);
  list-style: none;
}

.action {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 26px;
  padding: 0 6px;
  border: 0;
  border-radius: var(--radius-xs);
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}

.action:hover,
.action:focus-visible {
  outline: none;
  background: color-mix(in srgb, var(--canvas) 16%, transparent);
}

.action:disabled {
  opacity: 0.5;
  cursor: default;
}

.action svg {
  flex: none;
  width: 14px;
  height: 14px;
  opacity: 0.75;
}
</style>
