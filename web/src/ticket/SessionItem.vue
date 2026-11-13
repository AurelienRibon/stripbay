<script setup lang="ts">
import { computed } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import AgentDot from '../components/AgentDot.vue';
import CopyButton from '../components/CopyButton.vue';
import RelTime from '../components/RelTime.vue';
import { tildePath } from '../lib/format';
import { liveStatus } from '../lib/live-status';
import { sessionPresence } from '../lib/presence';
import { resumeCommand, sessionLabel } from './sessions';

// A Claude Code session that worked on the ticket: whether it hears the owner (the dot, and a line when it
// does not), what it is doing (the words on the right), and the command that resumes it.
const props = defineProps<{ session: TicketSession }>();

const command = computed(() => resumeCommand(props.session));
const presence = computed(() => sessionPresence(props.session));
</script>

<template>
  <div :class="['session', { live: session.live }]">
    <div class="head">
      <AgentDot v-if="presence" :presence="presence" />
      <span v-else class="ended" />
      <span class="name truncate" :title="session.sessionId">{{ sessionLabel(session) }}</span>
      <span v-if="session.live" :class="['state', presence]" :title="liveStatus(session.live.status).hint">
        {{ liveStatus(session.live.status).label }}
      </span>
      <span v-else class="state">ended</span>
    </div>
    <p class="where mono truncate" :title="session.cwd">
      {{ tildePath(session.cwd) }}<template v-if="session.branch"> on {{ session.branch }}</template>
    </p>
    <p v-if="session.listening" class="hears">Listening: your comments reach it</p>
    <p v-else-if="session.live" class="hears deaf">Not listening: your comments wait</p>
    <p class="seen">Last seen <RelTime :at="session.lastSeenAt" /></p>
    <CopyButton :text="command" label="Copy resume command" :title="command" class="resume" />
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
  color: var(--ink-2);
}

.live .state.needs-you {
  color: var(--amber);
}

.hears {
  color: var(--green);
  font-size: var(--text-xs);
  font-weight: 500;
}

.hears.deaf {
  color: var(--coral);
}

.where {
  color: var(--ink-3);
  font-size: 11.5px;
}

.seen {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.resume {
  align-self: flex-start;
  margin: 4px 0 0 -8px;
}
</style>
