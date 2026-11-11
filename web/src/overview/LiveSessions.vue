<script setup lang="ts">
import type { LiveSession } from '../../../src/core/types';
import LiveDot from '../components/LiveDot.vue';
import RelTime from '../components/RelTime.vue';
import { baseName, tildePath } from '../lib/format';

// Claude Code sessions running without a ticket: work happening that Docket does not track.
defineProps<{ sessions: LiveSession[] }>();
</script>

<template>
  <ul class="sessions">
    <li v-for="session in sessions" :key="session.sessionId" class="session" :title="session.cwd">
      <LiveDot :status="session.status" />
      <span class="text">
        <span class="name truncate">{{ session.name ?? baseName(session.cwd) }}</span>
        <span class="path truncate mono">{{ tildePath(session.cwd) }}</span>
      </span>
      <span class="side">
        <span class="status">{{ session.status }}</span>
        <RelTime :at="session.updatedAt" />
      </span>
    </li>
  </ul>
</template>

<style scoped>
.sessions {
  margin: 0;
  padding: 0;
  list-style: none;
}

.session {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
}

.text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.name {
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 500;
}

.path {
  color: var(--ink-3);
  font-size: 11.5px;
}

.side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.status {
  color: var(--green);
  font-weight: 500;
}
</style>
