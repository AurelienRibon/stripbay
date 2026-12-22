<script setup lang="ts">
import { computed, nextTick } from 'vue';
import { isLaunchable } from '../../../src/core/launch-rules';
import type { TicketDetail } from '../../../src/core/types';
import CopyButton from '../components/CopyButton.vue';
import { useReturnToList } from '../composables/leave';
import { useOverlay } from '../composables/overlay';
import AgentLauncher from './AgentLauncher.vue';
import ConversationPanel from './ConversationPanel.vue';
import { foldAway, unfold, unfoldInPlace } from './fold';
import SessionItem from './SessionItem.vue';

// Everything about the agents of the ticket, in one place: the launcher while an agent can start, the
// sessions that worked on it (latest first) with their conversation, and a prompt to start one by hand.
// The launcher folds away as an agent takes the ticket (a launched session takes its slot and lights up, so
// the eye follows the swap), and unfolds back when the agent is gone, in the room of its card once it is deleted.
const props = defineProps<{ ticket: TicketDetail }>();

const ARRIVE_MS = 2600; // a session that comes in stays lit that long
const arriveFor = `${ARRIVE_MS}ms`;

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

let folding = false; // the card of a deleted agent is on its way out

function foldSession(el: Element, done: () => void): void {
  folding = true;
  foldAway(el, () => {
    folding = false;
    done();
  });
}

// Out of the way until its room opens: the cards below would glide from where its full height pushes them.
function hide(el: Element): void {
  if (el instanceof HTMLElement) el.style.display = 'none';
}

function openLauncher(el: Element, done: () => void): void {
  void nextTick(() => {
    if (el instanceof HTMLElement) el.style.display = '';
    if (folding) unfoldInPlace(el, done);
    else unfold(el, done);
  });
}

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
      <Transition :css="false" @before-enter="hide" @enter="openLauncher" @leave="foldAway">
        <AgentLauncher v-if="launchable" :ticket="ticket" :leave="leave" />
      </Transition>
      <TransitionGroup name="arrive" :duration="ARRIVE_MS" @leave="foldSession">
        <SessionItem v-for="session in ticket.sessions" :key="session.sessionId" :session="session" :ticket="ticket" />
      </TransitionGroup>
    </div>
    <Transition :css="false" @enter="unfold" @leave="foldAway">
      <p v-if="!launchable && !ticket.sessions.length" class="none">No agent on it</p>
    </Transition>
    <CopyButton
      :text="`Use the stripbay skill: claim ${ticket.id} and work on it.`"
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

/* Only sessions that come in after the first render: the one the launcher just started, or a new one. Lit for a
   moment: a tint under its text and a ring around it, on a layer of its own whose opacity only fades. The layer
   covers the card, its border drawn again on top: the ring starts outside the border. */
.arrive-enter-active {
  position: relative;
  isolation: isolate;
}

.arrive-enter-active::after {
  content: '';
  position: absolute;
  inset: -1px;
  z-index: -1;
  border: inherit;
  border-radius: inherit;
  background: var(--accent-soft);
  box-shadow: 0 0 0 6px var(--accent-soft);
  opacity: 0;
  animation: arrive v-bind(arriveFor) var(--ease-out);
}

.arrive-move {
  transition: transform 300ms var(--ease-out);
}

@keyframes arrive {
  from {
    opacity: 1;
  }
}
</style>
