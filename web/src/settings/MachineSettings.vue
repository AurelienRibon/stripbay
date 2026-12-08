<script setup lang="ts">
import { CircleCheck, CircleX, Info, RefreshCw, Stethoscope, TriangleAlert } from 'lucide-vue-next';
import { computed, ref, type Component } from 'vue';
import type { CheckState } from '../../../src/core/types';
import CopyButton from '../components/CopyButton.vue';
import RelTime from '../components/RelTime.vue';
import StateMessage from '../components/StateMessage.vue';
import { checkAgain, doctor, machineProblems } from '../composables/doctor';
import { vTooltip } from '../composables/tooltip';
import SettingsCard from './SettingsCard.vue';

// What Stripbay needs of this Mac, as the server checks it every 10 minutes: each problem with the command that fixes
// it, to paste in a terminal before checking again.
const report = computed(() => doctor.data.value);
const state = computed(() => {
  const count = machineProblems.value.length;
  return count ? { label: `${count} to fix`, on: false } : { label: 'All good', on: true };
});
const checking = ref(false);

async function recheck(): Promise<void> {
  checking.value = true;
  await checkAgain();
  checking.value = false;
}

const ICONS: Record<CheckState, Component> = {
  ok: CircleCheck,
  blocking: CircleX,
  warning: TriangleAlert,
  info: Info,
};
const TONES: Record<CheckState, string> = {
  ok: 'tone-green',
  blocking: 'tone-red',
  warning: 'tone-amber',
  info: 'tone-muted',
};
</script>

<template>
  <SettingsCard title="Machine" :state="report ? state : undefined">
    <template #icon><Stethoscope /></template>
    <template #intro>What Stripbay needs on this Mac, checked every 10 minutes.</template>

    <StateMessage v-if="doctor.error.value && !report" title="Could not load the checks" tone="error">
      {{ doctor.error.value }}
    </StateMessage>
    <div v-else-if="doctor.loading.value" class="skeleton block" />
    <StateMessage v-else-if="!report" title="Not checked yet">
      The server checks the machine as it starts, in a few seconds.
    </StateMessage>

    <template v-else>
      <ul class="checks">
        <li v-for="check in report.checks" :key="check.id" :class="['check', check.state, TONES[check.state]]">
          <component :is="ICONS[check.state]" class="icon" />
          <span class="name">{{ check.name }}</span>
          <span v-if="check.state === 'ok'" class="message found" v-tooltip="check.message">{{ check.message }}</span>
          <span v-else class="message">{{ check.message }}</span>
          <div v-if="check.fix" class="fix">
            <code>{{ check.fix }}</code>
            <CopyButton :text="check.fix" hint="Copy the command" />
          </div>
        </li>
      </ul>
      <footer class="foot">
        <span>Checked <RelTime :at="report.checkedAt" /></span>
        <button type="button" class="btn btn-sm btn-ghost" :disabled="checking" @click="recheck">
          <RefreshCw :class="{ turning: checking }" />
          Check again
        </button>
      </footer>
    </template>
  </SettingsCard>
</template>

<style scoped>
.block {
  height: 240px;
  border-radius: var(--radius-sm);
}

.checks {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.check {
  display: grid;
  grid-template-columns: 16px minmax(120px, 11rem) minmax(0, 1fr);
  align-items: start;
  gap: 4px var(--s3);
  padding: 6px var(--s3);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
}

/* What calls for the owner stands out of the list, in the tone of how much it matters. */
.check.blocking,
.check.warning {
  padding-block: var(--s2) var(--s3);
  border: 1px solid color-mix(in srgb, var(--tone) 22%, transparent);
  background: var(--tone-soft);
}

/* On the first line of the row, whatever wraps under it. */
.icon {
  width: 15px;
  height: 15px;
  margin-top: 2px;
  color: var(--tone);
}

.name {
  font-weight: 600;
}

.check.info .name,
.check.info .message {
  color: var(--ink-3);
}

.message {
  overflow-wrap: anywhere;
  color: var(--ink-2);
}

/* What was found where all is well, a long path often: one line, whole in its tooltip. */
.message.found {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.check.blocking .message,
.check.warning .message {
  color: var(--tone);
  font-weight: 500;
}

.fix {
  display: flex;
  grid-column: 2 / -1;
  align-items: center;
  gap: var(--s2);
  min-width: 0;
}

.fix code {
  flex: 1;
  min-width: 0;
  padding: 5px 9px;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--surface);
  color: var(--ink);
  font-size: var(--text-xs);
  overflow-wrap: anywhere;
}

.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.turning {
  animation: turn 0.9s linear infinite;
}

@keyframes turn {
  to {
    transform: rotate(360deg);
  }
}
</style>
