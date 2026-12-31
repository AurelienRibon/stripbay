<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next';
import type { ListedApp } from '../../../src/core/types';
import SetupButton from '../components/SetupButton.vue';
import { useSetupHelp } from '../composables/appSetup';

// In the launcher of a ticket, why no agent can start in its app yet, and the button for it.
const props = defineProps<{ app: ListedApp }>();
const help = useSetupHelp(() => props.app);
</script>

<template>
  <div class="notice">
    <p class="title"><TriangleAlert />No agent can start here yet</p>
    <p class="why">{{ help.why.value }}</p>
    <SetupButton :app="app" :help="help" />
  </div>
</template>

<style scoped>
.notice {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px 12px;
  border: 1px solid var(--amber-line);
  border-radius: var(--radius-sm);
  background: var(--amber-soft);
  font-size: var(--text-sm);
}

.title {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--amber);
  font-weight: 600;
}

.title svg {
  width: 14px;
  height: 14px;
}

.why {
  color: var(--ink-2);
  text-wrap: pretty;
}
</style>
