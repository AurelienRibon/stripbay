<script setup lang="ts">
import { computed } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import ClaudeMark from '../components/ClaudeMark.vue';
import CopyButton from '../components/CopyButton.vue';
import LiveDot from '../components/LiveDot.vue';
import RelTime from '../components/RelTime.vue';
import { effortLook, modelName } from '../lib/agent-setup';
import { tildePath } from '../lib/format';
import { liveStatus } from '../lib/live-status';
import { resumeCommand, sessionLabel } from './sessions';
import StopAgent from './StopAgent.vue';

// A Claude Code session that worked on the ticket, the command that resumes it and, while it runs, the model
// and effort it thinks with and, in the background, a way to stop it.
const props = defineProps<{ session: TicketSession }>();

const command = computed(() => resumeCommand(props.session));
const setup = computed(() => props.session.live?.setup ?? null);
const effort = computed(() => (setup.value?.effort ? effortLook(setup.value.effort) : null));
</script>

<template>
  <div :class="['session', { live: session.live }]">
    <div class="head">
      <LiveDot v-if="session.live" :status="session.live.status" />
      <span v-else class="ended" />
      <span class="name truncate" :title="session.sessionId">{{ sessionLabel(session) }}</span>
      <span v-if="session.live" class="state" :title="liveStatus(session.live.status).hint">
        {{ liveStatus(session.live.status).label }}
      </span>
      <span v-else class="state">ended</span>
    </div>
    <p class="where mono truncate" :title="session.cwd">
      {{ tildePath(session.cwd) }}<template v-if="session.branch"> on {{ session.branch }}</template>
    </p>
    <p v-if="setup" class="setup" :title="setup.model">
      <ClaudeMark />
      <span class="model">{{ modelName(setup.model) }}</span>
      <template v-if="effort">
        · <span class="effort" :style="{ color: effort.color }">{{ effort.label }}</span> effort
      </template>
    </p>
    <p class="seen">Last seen <RelTime :at="session.lastSeenAt" /></p>
    <div class="actions">
      <CopyButton :text="command" label="Copy resume command" :title="command" />
      <StopAgent v-if="session.live?.jobId" :session="session" />
    </div>
  </div>
</template>

<style scoped>
.session {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
}

.head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ended {
  flex: none;
  width: 7px;
  height: 7px;
  border: 1.5px solid var(--ink-4);
  border-radius: 50%;
}

.name {
  flex: 1;
  font-weight: 600;
}

.state {
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.live .state {
  color: var(--green);
}

.where {
  color: var(--ink-3);
  font-size: 11.5px;
}

.setup {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.setup svg {
  flex: none;
  width: 11px;
  height: 11px;
  margin-right: 1px;
  color: var(--claude);
}

.model {
  color: var(--ink-2);
  font-weight: 500;
}

.effort {
  font-weight: 600;
}

.seen {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.actions {
  display: flex;
  justify-content: space-between;
  margin: 4px -8px 0;
}
</style>
