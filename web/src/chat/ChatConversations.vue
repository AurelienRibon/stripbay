<script setup lang="ts">
import { chat } from '../composables/chat';
import ConversationItem from './ConversationItem.vue';

// Every conversation of the chat, latest first, to pick one up again. The agent works on one message at a time:
// while it does, the others wait.
const emit = defineEmits<{ resume: [sessionId: string] }>();

const { conversations, sessionId, busy } = chat;
</script>

<template>
  <div class="list">
    <h3 class="heading">Conversations</h3>
    <p v-if="busy" class="note">The agent is on a message: pick another conversation once it is done, or stop it.</p>
    <template v-if="conversations?.length">
      <ConversationItem
        v-for="conversation in conversations"
        :key="conversation.sessionId"
        :conversation="conversation"
        :current="conversation.sessionId === sessionId"
        :disabled="busy && conversation.sessionId !== sessionId"
        @pick="emit('resume', conversation.sessionId)"
      />
    </template>
    <p v-else-if="conversations" class="empty">
      None yet. Each conversation you start waits here, to pick up again from any page.
    </p>
  </div>
</template>

<style scoped>
.list {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  min-height: 0;
  padding: var(--s3) var(--s4) var(--s4);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.heading {
  margin: 0 0 var(--s1);
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.note,
.empty {
  margin-bottom: var(--s2);
  color: var(--ink-2);
  font-size: var(--text-sm);
}
</style>
