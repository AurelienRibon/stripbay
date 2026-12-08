<script setup lang="ts">
import { computed } from 'vue';
import { parseStatusChange } from '../../../src/core/status-rules';
import type { ChatConversation, ChatPage } from '../../../src/core/types';
import ClaudeMark from '../components/ClaudeMark.vue';
import RelTime from '../components/RelTime.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { chat } from '../composables/chat';
import { moveLabel } from '../lib/activity';
import { now } from '../lib/time';
import ConversationItem from './ConversationItem.vue';
import type { SeenView } from './view';

// What the chat offers before a conversation, without asking the agent anything: the last one to continue, the
// ones before (on a ticket, those written from it first), the tickets the owner just acted on, and a few first
// messages for the page he is on.
const props = defineProps<{ seen: SeenView | null }>();
const emit = defineEmits<{ resume: [sessionId: string]; browse: []; suggest: [text: string] }>();

const CONTINUE_WITHIN_MS = 24 * 3600_000;
const RECENT_SHOWN = 3;

const SUGGESTIONS: Record<ChatPage, string[]> = {
  ticket: ['Schedule this ticket', 'Sum up where it stands', 'What is left to do on it?', 'What happened on it?'],
  app: ['What should I look at first?', 'What is blocked, and on what?'],
  overview: ['What needs me right now?', 'What happened since yesterday?'],
  agents: ['What are the agents doing right now?'],
  journal: ['Any problem I should know about?'],
  settings: ['What needs me right now?'],
};

const all = computed(() => chat.conversations.value ?? []);
const latest = computed(() => {
  const [first] = all.value;
  return first && now.value - Date.parse(first.lastAt) < CONTINUE_WITHIN_MS ? first : null;
});
const recent = computed(() => {
  const rest = all.value.filter((conversation) => conversation !== latest.value);
  const ticket = props.seen?.view.page === 'ticket' ? props.seen.view.ticketId : null;
  const aboutIt = (conversation: ChatConversation) => ticket !== null && conversation.pages.includes(ticket);
  return [...rest.filter(aboutIt), ...rest.filter((conversation) => !aboutIt(conversation))].slice(0, RECENT_SHOWN);
});
const more = computed(() => all.value.length > recent.value.length + (latest.value ? 1 : 0));
// Each with the status it moved the ticket to, none for an agent launched or resumed.
const moves = computed(() => chat.moves.value.map((move) => ({ move, to: parseStatusChange(move.title)?.to ?? null })));
const suggestions = computed(() => (props.seen ? SUGGESTIONS[props.seen.view.page] : []));
// Nothing to go back to yet: what the chat is for.
const firstTime = computed(() => chat.conversations.value?.length === 0 && moves.value.length === 0);
</script>

<template>
  <div class="welcome">
    <template v-if="firstTime">
      <p class="lead">It sees the page you are on, and works Docket for you.</p>
      <p class="more">
        Schedule a ticket, add or sort a few, launch an agent, or ask where things stand. One conversation at a time,
        that follows you from page to page, and waits here once you are done.
      </p>
    </template>

    <section v-if="latest" class="group" aria-labelledby="chat-continue">
      <h3 id="chat-continue" class="heading">Continue</h3>
      <ConversationItem :conversation="latest" class="latest" @pick="emit('resume', latest.sessionId)" />
    </section>

    <section v-if="recent.length" class="group" aria-labelledby="chat-recent">
      <h3 id="chat-recent" class="heading">Recent</h3>
      <ConversationItem
        v-for="conversation in recent"
        :key="conversation.sessionId"
        :conversation="conversation"
        @pick="emit('resume', conversation.sessionId)"
      />
      <button v-if="more" type="button" class="link" @click="emit('browse')">All conversations</button>
    </section>

    <section v-if="moves.length" class="group" aria-labelledby="chat-moves">
      <h3 id="chat-moves" class="heading">Your last moves</h3>
      <RouterLink v-for="{ move, to } in moves" :key="move.id" :to="`/t/${move.ticketId}`" class="move">
        <StatusIcon v-if="to" :status="to" class="move-icon" />
        <ClaudeMark v-else class="move-icon agent" />
        <span class="text">
          <span class="label">{{ moveLabel(move) }}</span>
          <span class="ticket">
            <span class="num">{{ move.ticketId }}</span>
            <span class="truncate">{{ move.ticketTitle }}</span>
          </span>
        </span>
        <RelTime :at="move.createdAt" class="when" />
      </RouterLink>
    </section>

    <ul v-if="suggestions.length" class="suggestions">
      <li v-for="suggestion in suggestions" :key="suggestion">
        <button type="button" class="suggestion" @click="emit('suggest', suggestion)">{{ suggestion }}</button>
      </li>
    </ul>
    <p class="key"><kbd>A</kbd> opens the chat from any page</p>
  </div>
</template>

<style scoped>
/* Set against the composer, below what it holds: the first child takes the room left above. */
.welcome {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--s2);
  min-height: 0;
  padding: var(--s4);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.welcome > :first-child {
  margin-top: auto;
}

.lead {
  color: var(--ink);
  font-size: var(--text-lg);
  font-weight: 600;
  text-wrap: balance;
}

.more {
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.group {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.group + .group {
  margin-top: var(--s2);
}

.heading {
  margin: 0 0 2px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

/* The one to go back to stands out from the rest. */
.group .latest {
  margin: 2px 0 0;
  width: 100%;
  border: 1px solid var(--line);
  background: var(--surface);
}

.group .latest:hover {
  border-color: var(--line-strong);
}

.link {
  margin-top: 2px;
  padding: 2px 0;
  border: 0;
  background: none;
  color: var(--ink-2);
  font-size: var(--text-xs);
  text-decoration: underline;
  text-decoration-color: var(--line-strong);
  text-underline-offset: 3px;
  cursor: pointer;
}

.link:hover {
  color: var(--ink);
}

.move {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  gap: 10px;
  width: calc(100% + 16px);
  margin: 0 -8px;
  padding: 7px 8px;
  border-radius: var(--radius-sm);
  transition: background-color 120ms var(--ease-out);
}

.move:hover {
  background: color-mix(in srgb, var(--ink) 4%, transparent);
}

.move-icon {
  width: 14px;
  height: 14px;
  margin-top: 2px;
}

.agent {
  color: var(--claude);
}

.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.label {
  color: var(--ink);
  font-size: var(--text-sm);
  line-height: 1.4;
}

.ticket {
  display: flex;
  gap: 6px;
  min-width: 0;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.ticket .num {
  flex: none;
  font-weight: 500;
}

.when {
  padding-top: 2px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.suggestions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: var(--s3) 0 0;
  padding: 0;
  list-style: none;
}

.suggestion {
  padding: 6px 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--ink-2);
  font-size: var(--text-sm);
  text-align: left;
  cursor: pointer;
  transition:
    border-color 150ms var(--ease-out),
    background-color 150ms var(--ease-out);
}

.suggestion:hover {
  border-color: var(--line-strong);
  background: var(--surface-2);
  color: var(--ink);
}

.key {
  margin-top: var(--s3);
  color: var(--ink-3);
  font-size: var(--text-xs);
}
</style>
