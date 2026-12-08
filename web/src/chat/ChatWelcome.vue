<script setup lang="ts">
import { computed } from 'vue';
import type { ChatConversation } from '../../../src/core/types';
import { chat } from '../composables/chat';
import { now } from '../lib/time';
import ConversationItem from './ConversationItem.vue';
import type { SeenView } from './view';

// What the chat offers before a conversation, without asking the agent anything: the last one to continue and the
// ones before (on a ticket, those written from it first), five in all, then the way to the others.
const props = defineProps<{ seen: SeenView | null }>();
const emit = defineEmits<{ resume: [sessionId: string]; browse: [] }>();

const CONTINUE_WITHIN_MS = 24 * 3600_000;
const SHOWN = 5;

const all = computed(() => chat.conversations.value ?? []);
const latest = computed(() => {
  const [first] = all.value;
  return first && now.value - Date.parse(first.lastAt) < CONTINUE_WITHIN_MS ? first : null;
});
const recent = computed(() => {
  const rest = all.value.filter((conversation) => conversation !== latest.value);
  const ticket = props.seen?.view.page === 'ticket' ? props.seen.view.ticketId : null;
  const aboutIt = (conversation: ChatConversation) => ticket !== null && conversation.pages.includes(ticket);
  const sorted = [...rest.filter(aboutIt), ...rest.filter((conversation) => !aboutIt(conversation))];
  return sorted.slice(0, SHOWN - (latest.value ? 1 : 0));
});
const more = computed(() => all.value.length > recent.value.length + (latest.value ? 1 : 0));
// Nothing to go back to yet: what the chat is for.
const firstTime = computed(() => chat.conversations.value?.length === 0);
</script>

<template>
  <div class="welcome">
    <template v-if="firstTime">
      <p class="lead">It sees the page you are on, and works Stripbay for you.</p>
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
        dense
        @pick="emit('resume', conversation.sessionId)"
      />
      <button v-if="more" type="button" class="link" @click="emit('browse')">All conversations</button>
    </section>

    <p v-if="firstTime" class="key"><kbd>A</kbd> opens the chat from any page</p>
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

.key {
  margin-top: var(--s3);
  color: var(--ink-3);
  font-size: var(--text-xs);
}
</style>
