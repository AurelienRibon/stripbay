<script setup lang="ts">
import { Eye, Paperclip } from 'lucide-vue-next';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import type { ChatEntry } from '../../../src/core/types';
import ClaudeMark from '../components/ClaudeMark.vue';
import MarkdownView from '../components/MarkdownView.vue';
import { chatFileUrl } from '../lib/api';
import ToolCall from '../ticket/ToolCall.vue';

// The conversation with the agent: what the owner wrote on the right, with what he was looking at, and on the left
// what the agent says and does, as it does it. It follows the latest step unless the owner scrolled up to read.
const props = defineProps<{ entries: ChatEntry[]; busy: boolean; error: string | null }>();

const AT_END_PX = 4;
const IMAGE = /\.(png|jpe?g|gif|webp|avif)$/i;

const scroller = ref<HTMLElement>();
let pinned = true;
let lastTop = 0;

// A reply the agent has not written a word of yet shows nothing.
const shown = computed(() => props.entries.filter((entry) => entry.kind !== 'reply' || entry.text.trim() !== ''));

// Between two steps the agent thinks: nothing on screen says so but this. A reply being written, or a tool that
// runs, says it is at work by itself.
const thinking = computed(() => {
  const last = shown.value.at(-1);
  if (!props.busy) return false;
  return !last || last.kind === 'prompt' || last.kind === 'notice' || (last.kind === 'tool' && last.output !== null);
});

watch(
  () => [props.entries, props.error],
  async () => {
    if (!pinned) return;
    await nextTick();
    toEnd();
  },
);

onMounted(toEnd);

function toEnd(): void {
  scroller.value?.scrollTo({ top: scroller.value.scrollHeight });
}

// A screenshot that loads makes the conversation taller: its end stays in view.
function onLoad(): void {
  if (pinned) toEnd();
}

// Scrolling up to read stops the following, however little: back at the end, it resumes.
function onScroll(): void {
  const element = scroller.value;
  if (!element) return;
  const atEnd = element.scrollHeight - element.scrollTop - element.clientHeight < AT_END_PX;
  if (atEnd) pinned = true;
  else if (element.scrollTop < lastTop) pinned = false;
  lastTop = element.scrollTop;
}

// The owner sent something: back to the end, wherever he was reading.
function follow(): void {
  pinned = true;
  void nextTick(toEnd);
}

defineExpose({ follow });
</script>

<template>
  <div ref="scroller" class="log" aria-live="polite" @scroll="onScroll" @load.capture="onLoad">
    <template v-for="(entry, index) in shown" :key="index">
      <article v-if="entry.kind === 'prompt'" class="prompt">
        <ul v-if="entry.files.length" class="files">
          <li v-for="file in entry.files" :key="file">
            <a :href="chatFileUrl(file)" target="_blank" rel="noopener" :aria-label="`Open ${file}`">
              <img v-if="IMAGE.test(file)" :src="chatFileUrl(file)" alt="" />
              <span v-else class="file"><Paperclip />{{ file }}</span>
            </a>
          </li>
        </ul>
        <MarkdownView v-if="entry.text" :source="entry.text" typed small class="words" />
        <p v-if="entry.about" class="about"><Eye />{{ entry.about }}</p>
      </article>
      <MarkdownView v-else-if="entry.kind === 'reply'" :source="entry.text" small class="reply" />
      <ToolCall v-else-if="entry.kind === 'tool'" :tool="entry" :running="busy && entry.output === null" class="step" />
      <p v-else class="notice">{{ entry.text }}</p>
    </template>
    <p v-if="thinking" class="thinking"><ClaudeMark />Working on it</p>
    <div v-if="error" class="error" role="alert">
      <p class="title">The agent stopped on an error</p>
      <p>{{ error }}</p>
      <p>Send your message again, or start a new conversation.</p>
    </div>
  </div>
</template>

<style scoped>
.log {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--s2);
  min-height: 0;
  padding: var(--s4);
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* What the owner wrote: a block on the right, set apart from the turn before it. */
.prompt {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  margin-top: var(--s3);
}

.prompt:first-child {
  margin-top: 0;
}

.words {
  max-width: 88%;
  padding: 7px 12px;
  border-radius: var(--radius-lg) var(--radius-lg) var(--radius-xs) var(--radius-lg);
  background: var(--surface-2);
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

.files {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.files a {
  display: block;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  color: var(--ink-2);
  transition: border-color 150ms var(--ease-out);
}

.files a:hover {
  border-color: var(--line-strong);
}

.files img {
  display: block;
  max-width: 180px;
  max-height: 120px;
  object-fit: cover;
}

.file {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  font-size: var(--text-sm);
}

.file svg {
  width: 13px;
  height: 13px;
}

/* The conversation of a ticket indents its tools under the mark of the agent: here they start at the edge. */
.step {
  margin-left: -2px;
}

.notice {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.thinking {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--ink-3);
  font-size: var(--text-sm);
  animation: breathe 1.6s ease-in-out infinite;
}

.thinking svg {
  width: 13px;
  height: 13px;
  color: var(--claude);
}

@keyframes breathe {
  50% {
    opacity: 0.45;
  }
}

@media (prefers-reduced-motion: reduce) {
  .thinking {
    animation: none;
  }
}

.error {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: var(--s2);
  padding: var(--s3);
  border: 1px solid color-mix(in srgb, var(--red) 30%, transparent);
  border-radius: var(--radius-md);
  background: var(--red-soft);
  color: var(--ink-2);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

.error .title {
  color: var(--ink);
  font-weight: 600;
}
</style>
