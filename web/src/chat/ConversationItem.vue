<script setup lang="ts">
import { Eye, MessageSquare } from 'lucide-vue-next';
import type { ChatConversation } from '../../../src/core/types';
import RelTime from '../components/RelTime.vue';

// A conversation of the chat, to pick up again: how it began, where the owner was, and when it was last active.
// Dense, it holds on one line.
defineProps<{ conversation: ChatConversation; current?: boolean; disabled?: boolean; dense?: boolean }>();
defineEmits<{ pick: [] }>();
</script>

<template>
  <button type="button" :class="['item', { current, dense }]" :disabled="disabled" @click="$emit('pick')">
    <MessageSquare class="icon" />
    <span class="text">
      <span v-if="conversation.text" class="words">{{ conversation.text }}</span>
      <span v-else class="words none">Files, without words</span>
      <span v-if="conversation.about" class="about"><Eye />{{ conversation.about }}</span>
    </span>
    <span class="when">
      <span v-if="current" class="tag">Open</span>
      <RelTime v-else :at="conversation.lastAt" />
    </span>
  </button>
</template>

<style scoped>
.item {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  gap: 10px;
  width: calc(100% + 16px);
  margin: 0 -8px;
  padding: 7px 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--ink);
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms var(--ease-out);
}

.item:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ink) 4%, transparent);
}

.item:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.icon {
  width: 14px;
  height: 14px;
  margin-top: 2px;
  color: var(--ink-3);
}

.current .icon {
  color: var(--claude);
}

.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.words {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  font-size: var(--text-sm);
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.none {
  color: var(--ink-3);
  font-style: italic;
}

.about {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.about svg {
  width: 12px;
  height: 12px;
}

.dense .text {
  flex-direction: row;
  align-items: baseline;
  gap: 8px;
}

.dense .words {
  display: block;
  flex: 0 1 auto;
  min-width: 0;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.dense .about {
  flex: none;
}

.dense .about svg {
  align-self: center;
}

.when {
  padding-top: 2px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.tag {
  color: var(--claude);
  font-weight: 500;
}
</style>
