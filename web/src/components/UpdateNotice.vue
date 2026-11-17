<script setup lang="ts">
import { CircleAlert, RefreshCw } from 'lucide-vue-next';
import { computed } from 'vue';
import { useResource } from '../composables/resource';
import { vTooltip } from '../composables/tooltip';
import { reloadNow, reloadPending } from '../composables/version';
import { fetchUpdateStatus } from '../lib/api';

// Docket follows its own main branch. Nothing shows while that works: only an update it cannot apply
// (the main checkout is in the way, or the new version does not build), and a new version waiting for
// the owner to reload.
const status = useResource(fetchUpdateStatus);

const trouble = computed(() => {
  const update = status.data.value;
  if (update?.state === 'blocked') return { title: 'Update blocked', tone: 'tone-amber', message: update.message };
  if (update?.state === 'failed') return { title: 'Update failed', tone: 'tone-red', message: update.message };
  return null;
});
</script>

<template>
  <button
    v-if="reloadPending"
    type="button"
    class="notice reload tone-blue"
    v-tooltip="'Reload the page to get the new version'"
    @click="reloadNow"
  >
    <RefreshCw />
    <span class="title">New version ready</span>
    <span class="action">Reload</span>
  </button>
  <div v-else-if="trouble" :class="['notice', trouble.tone]" role="status">
    <CircleAlert />
    <span class="title">{{ trouble.title }}</span>
    <span class="message">Docket stays on the previous version: {{ trouble.message }}.</span>
  </div>
</template>

<style scoped>
.notice {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  align-items: center;
  gap: 2px 8px;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--tone) 22%, transparent);
  border-radius: var(--radius-sm);
  background: var(--tone-soft);
  font-size: var(--text-sm);
  text-align: left;
}

.notice svg {
  width: 14px;
  height: 14px;
  color: var(--tone);
}

.title {
  color: var(--tone);
  font-weight: 600;
}

.message {
  grid-column: 1 / -1;
  color: var(--ink-2);
  font-size: var(--text-xs);
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.reload {
  cursor: pointer;
}

.action {
  color: var(--tone);
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
