<script setup lang="ts">
import { computed } from 'vue';
import { isLaunchable } from '../../../src/core/launch-rules';
import type { TicketDetail } from '../../../src/core/types';
import CopyButton from '../components/CopyButton.vue';
import { useReturnToList } from '../composables/leave';
import { useOverlay } from '../composables/overlay';
import AgentLauncher from './AgentLauncher.vue';
import ConversationPanel from './ConversationPanel.vue';
import { foldAway, unfold } from './fold';
import SessionItem from './SessionItem.vue';

// Everything about the agents of the ticket, in one place: the launcher while an agent can start, the
// sessions that worked on it (latest first) with their conversation, and a prompt to start one by hand.
// The launcher folds away as an agent takes the ticket (a launched session takes its slot and lights up, so
// the eye follows the swap), and unfolds back when the agent is gone.
const props = defineProps<{ ticket: TicketDetail }>();

const conversation = useOverlay('conversation');
const returnToList = useReturnToList();
const conversationSession = computed(
  () => props.ticket.sessions.find((session) => session.sessionId === conversation.value.value) ?? null,
);

// A ticket still to do, or one in progress whose agent is gone.
const launchable = computed(
  () =>
    isLaunchable(props.ticket.status) &&
    !(props.ticket.status === 'doing' && props.ticket.sessions.some((session) => session.live)),
);

// From the app's list, where the user sees the ticket move to Doing as the agent takes it.
function leave(): Promise<void> {
  return returnToList(props.ticket.app);
}
</script>

<template>
  <section class="agent">
    <h2>
      Agent
      <span v-if="ticket.sessions.length > 1" class="num count">{{ ticket.sessions.length }} sessions</span>
    </h2>
    <div class="cards">
      <Transition :css="false" @enter="unfold" @leave="foldAway">
        <AgentLauncher v-if="launchable" :ticket="ticket" :leave="leave" />
      </Transition>
      <TransitionGroup name="arrive">
        <SessionItem v-for="session in ticket.sessions" :key="session.sessionId" :session="session" :ticket="ticket" />
      </TransitionGroup>
    </div>
    <p v-if="!launchable && !ticket.sessions.length" class="none">No agent session has worked on it</p>
    <CopyButton
      :text="`Use the docket skill: claim ${ticket.id} and work on it.`"
      label="Copy agent prompt"
      hint="A prompt to paste in a Claude Code session"
      class="prompt"
    />
    <ConversationPanel :session="conversationSession" @close="conversation.close()" />
  </section>
</template>

<style scoped>
.agent {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}

h2 {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.count {
  color: var(--ink-4);
}

.cards {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}

.cards:empty {
  display: none;
}

.none {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.prompt {
  align-self: stretch;
  height: 32px;
  margin-top: var(--s1);
  border: 1px solid var(--line-strong);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  color: var(--ink);
}

.prompt:hover {
  background: var(--surface-2);
}

/* Only sessions that come in after the first render: the one the launcher just started, or a new one. */
.arrive-enter-active {
  animation: arrive 2.6s var(--ease-out);
}

.arrive-move {
  transition: transform 300ms var(--ease-out);
}

@keyframes arrive {
  from {
    box-shadow: 0 0 0 6px var(--accent-soft);
    background-color: var(--accent-soft);
  }
}
</style>
