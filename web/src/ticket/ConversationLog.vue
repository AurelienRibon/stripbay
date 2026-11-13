<script setup lang="ts">
import { Bell, User } from 'lucide-vue-next';
import { nextTick, ref, watch, watchEffect } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import ClaudeMark from '../components/ClaudeMark.vue';
import MarkdownView from '../components/MarkdownView.vue';
import RelTime from '../components/RelTime.vue';
import StateMessage from '../components/StateMessage.vue';
import { useResource } from '../composables/resource';
import { fetchConversation } from '../lib/api';
import ToolCall from './ToolCall.vue';

// What the session was asked, said and did. Fetched when mounted, then every few seconds while the session
// runs. It opens on the latest step and follows the new ones, unless the owner scrolled up to read.
const props = defineProps<{ session: TicketSession }>();

const POLL_MS = 3000;
const PINNED_WITHIN_PX = 48;

const { data, error, notFound, loading, reload } = useResource(
  () => fetchConversation(props.session.ticketId, props.session.sessionId),
  () => props.session.sessionId,
);

const scroller = ref<HTMLElement>();
let pinned = true;

watchEffect((onCleanup) => {
  if (!props.session.live) return;
  const timer = setInterval(() => void reload(), POLL_MS);
  onCleanup(() => clearInterval(timer));
});

// Each poll brings a new list: only new steps move the view.
watch(
  () => data.value?.length,
  async () => {
    if (!pinned) return;
    await nextTick();
    scroller.value?.scrollTo({ top: scroller.value.scrollHeight });
  },
);

function onScroll(): void {
  const element = scroller.value;
  if (element) pinned = element.scrollHeight - element.scrollTop - element.clientHeight < PINNED_WITHIN_PX;
}
</script>

<template>
  <div ref="scroller" class="log" @scroll="onScroll">
    <div v-if="loading" class="skeletons">
      <span class="skeleton" style="width: 70%; height: 44px" />
      <span class="skeleton" style="width: 90%; height: 14px" />
      <span class="skeleton" style="width: 55%; height: 14px" />
    </div>
    <StateMessage v-else-if="notFound" title="No conversation to show">
      Claude Code no longer keeps the transcript of this session: it removes old ones.
    </StateMessage>
    <StateMessage v-else-if="!data" title="Could not read the conversation" tone="error">{{ error }}</StateMessage>
    <StateMessage v-else-if="!data.length" title="Nothing said yet" />
    <template v-for="(entry, index) in data" v-else :key="index">
      <article v-if="entry.kind === 'prompt'" class="prompt">
        <header class="who">
          <User />
          Prompt
          <RelTime :at="entry.at" class="when" />
        </header>
        <MarkdownView :source="entry.text" :ticket-id="session.ticketId" small />
      </article>
      <article v-else-if="entry.kind === 'reply'" class="reply">
        <ClaudeMark class="mark" />
        <MarkdownView :source="entry.text" :ticket-id="session.ticketId" small />
      </article>
      <ToolCall v-else-if="entry.kind === 'tool'" :tool="entry" :running="!!session.live && entry.output === null" />
      <p v-else class="notice">
        <Bell />
        <span>{{ entry.text }}</span>
        <RelTime :at="entry.at" class="when" />
      </p>
    </template>
  </div>
</template>

<style scoped>
.log {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s4) var(--s5) var(--s8);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.skeletons {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

.prompt {
  margin: var(--s3) 0 var(--s1);
  padding: var(--s2) var(--s3) var(--s3);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface-2);
}

.prompt:first-child {
  margin-top: 0;
}

.who {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 2px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.who svg {
  width: 13px;
  height: 13px;
}

.when {
  margin-left: auto;
  color: var(--ink-4);
  font-size: var(--text-xs);
  white-space: nowrap;
}

.reply {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr);
  gap: var(--s2);
  margin: var(--s1) 0;
}

.mark {
  width: 14px;
  height: 14px;
  margin-top: 4px;
  color: var(--claude);
}

.notice {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: var(--s2) 0;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.notice svg {
  flex: none;
  width: 13px;
  height: 13px;
}
</style>
