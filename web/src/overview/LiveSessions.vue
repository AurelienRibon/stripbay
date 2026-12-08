<script setup lang="ts">
import { computed, ref } from 'vue';
import type { LiveSession } from '../../../src/core/types';
import AgentDot from '../components/AgentDot.vue';
import CopyButton from '../components/CopyButton.vue';
import RelTime from '../components/RelTime.vue';
import { vTooltip } from '../composables/tooltip';
import { baseName, tildePath } from '../lib/format';
import { liveStatus } from '../lib/live-status';
import type { Presence } from '../lib/presence';

// Claude Code sessions running without a ticket: work happening that Stripbay does not track.
// Each row copies a prompt to paste into that session to bring it under tracking.
const props = defineProps<{ sessions: LiveSession[] }>();

const COLLAPSED = 6;
const TRACK_PROMPT =
  'Use the stripbay skill: create a ticket for the work of this session in the right app, claim it, and journal where you are.';

const expanded = ref(false);
const shown = computed(() => (expanded.value ? props.sessions : props.sessions.slice(0, COLLAPSED)));

function presence(session: LiveSession): Presence | 'neutral' {
  if (session.apiError) return 'stalled';
  return session.status === 'waiting' ? 'needs-you' : 'neutral';
}
</script>

<template>
  <ul class="sessions">
    <li v-for="session in shown" :key="session.sessionId" class="session" v-tooltip="session.cwd">
      <AgentDot :presence="presence(session)" />
      <span class="text">
        <span class="name truncate">{{ session.name ?? baseName(session.cwd) }}</span>
        <span class="path truncate mono">{{ tildePath(session.cwd) }}</span>
      </span>
      <span class="side">
        <span :class="['status', { stalled: session.apiError }]" v-tooltip="liveStatus(session).hint">
          {{ liveStatus(session).label }}
        </span>
        <RelTime :at="session.updatedAt" />
      </span>
      <CopyButton :text="TRACK_PROMPT" hint="Copy a prompt that makes this session track its work" class="copy" />
    </li>
  </ul>
  <button v-if="sessions.length > COLLAPSED" type="button" class="more" @click="expanded = !expanded">
    {{ expanded ? 'Show less' : `Show all ${sessions.length}` }}
  </button>
</template>

<style scoped>
.sessions {
  margin: 0;
  padding: 0;
  list-style: none;
}

.session {
  position: relative;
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

.status.stalled {
  color: var(--red);
}

/* The copy button takes the place of the status and time on hover. */
.side,
.copy {
  transition: opacity 150ms var(--ease-out);
}

.copy {
  position: absolute;
  top: 50%;
  right: 0;
  translate: 0 -50%;
  color: var(--ink-2);
  opacity: 0;
}

.session:hover .copy,
.session:focus-within .copy {
  opacity: 1;
}

.session:hover .side,
.session:focus-within .side {
  opacity: 0;
}

.more {
  margin-top: 2px;
  padding: 2px 0;
  border: 0;
  background: none;
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
}

.more:hover {
  color: var(--ink);
}
</style>
