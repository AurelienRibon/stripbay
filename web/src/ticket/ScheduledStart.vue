<script setup lang="ts">
import { CalendarClock, Play } from 'lucide-vue-next';
import { AGENT_MODEL_NAMES, type AgentLaunch } from '../../../src/core/types';
import { vTooltip } from '../composables/tooltip';
import { EFFORT_LABELS, modelTone, setupLabel } from '../lib/agent-setup';
import { absoluteTime, localZone, now, startTime, timeUntil } from '../lib/time';

// A scheduled ticket, in place of the launcher: when Stripbay launches its agent by itself, and which one. Change opens
// the launcher on that time and agent, Remove keeps the ticket to do with no agent coming, Launch now does not wait.
defineProps<{ startAt: string; agent: AgentLaunch; busy: boolean }>();
const emit = defineEmits<{ change: []; remove: []; launch: [] }>();
</script>

<template>
  <section class="scheduled">
    <header>
      <span class="title"><CalendarClock />Starts by itself</span>
      <span class="until num">{{ timeUntil(startAt, now) }}</span>
    </header>
    <p class="when" v-tooltip="`${absoluteTime(startAt)}, ${localZone()}`">{{ startTime(startAt, now) }}</p>
    <p class="who">
      <span
        :class="['chip', 'toned', modelTone(agent.model)]"
        v-tooltip="`${AGENT_MODEL_NAMES[agent.model]}, ${EFFORT_LABELS[agent.effort]} effort`"
        >{{ setupLabel(agent) }}</span
      >
      <span class="zone">{{ localZone() }}</span>
    </p>
    <div class="actions">
      <button type="button" class="btn btn-sm" :disabled="busy" @click="emit('change')">Change</button>
      <button type="button" class="btn btn-sm btn-ghost" :disabled="busy" @click="emit('remove')">Remove</button>
      <button
        type="button"
        class="btn btn-sm now"
        :disabled="busy"
        v-tooltip="'Launch this agent now, without waiting'"
        @click="emit('launch')"
      >
        <Play />Launch now
      </button>
    </div>
  </section>
</template>

<style scoped>
.scheduled {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s3);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-md);
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--text-sm);
}

.title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--blue);
  font-weight: 500;
}

.title svg {
  width: 15px;
  height: 15px;
}

.until {
  color: var(--ink-3);
}

.when {
  font-size: var(--text-xl);
  font-weight: 600;
  letter-spacing: -0.01em;
}

.who {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.zone {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.actions {
  display: flex;
  gap: 6px;
  margin-top: var(--s1);
  padding-top: var(--s3);
  border-top: 1px solid var(--line);
}

.now {
  margin-left: auto;
}
</style>
