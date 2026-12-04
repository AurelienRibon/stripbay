<script setup lang="ts">
import { GitPullRequest, User } from 'lucide-vue-next';
import { computed, onMounted, onScopeDispose, ref, type Component } from 'vue';
import type { Author, TicketEvent } from '../../../src/core/types';
import ClaudeMark from '../components/ClaudeMark.vue';
import MarkdownView from '../components/MarkdownView.vue';
import RelTime from '../components/RelTime.vue';
import { entryMarkdown } from '../lib/entry';

// One thing the agent was asked, quoted: who asked and when, then the words, cut to their first lines with a
// button to read the rest. A comment reads whole, what Docket read on a pull request by its title.
const props = defineProps<{ event: TicketEvent }>();

const who = computed(() => WHO[props.event.author]);
const source = computed(() => (props.event.kind === 'comment' ? entryMarkdown(props.event) : props.event.title));

const box = ref<HTMLElement>();
const expanded = ref(false);
const overflows = ref(false);

// Measured while clamped only: once expanded, the button stays to fold it back.
function measure(): void {
  const el = box.value;
  if (el && !expanded.value) overflows.value = el.scrollHeight > el.clientHeight + 1;
}

const observer = new ResizeObserver(measure);
onMounted(() => box.value && observer.observe(box.value));
onScopeDispose(() => observer.disconnect());
</script>

<script lang="ts">
const WHO: Record<Author, { label: string; icon: Component }> = {
  user: { label: 'You', icon: User },
  agent: { label: 'Agent of another ticket', icon: ClaudeMark },
  docket: { label: 'Docket', icon: GitPullRequest },
};
</script>

<template>
  <li class="quoted">
    <header class="who">
      <component :is="who.icon" class="icon" aria-hidden="true" />
      <span class="name">{{ who.label }}</span>
      <RelTime :at="event.createdAt" />
    </header>
    <div ref="box" :class="['text', { clamped: !expanded }]">
      <MarkdownView :source="source" :ticket-id="event.ticketId" small />
    </div>
    <button v-if="overflows" type="button" class="toggle" :aria-expanded="expanded" @click="expanded = !expanded">
      {{ expanded ? 'Show less' : 'Show more' }}
    </button>
  </li>
</template>

<style scoped>
.quoted {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}

.who {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.icon {
  width: 12px;
  height: 12px;
}

.name {
  color: var(--ink-2);
  font-weight: 600;
}

.name::after {
  content: '·';
  margin-left: 5px;
  color: var(--ink-4);
  font-weight: 400;
}

.text {
  width: 100%;
  color: var(--ink-2);
  font-size: var(--text-sm);
  line-height: 1.55;
}

.text :deep(.prose) {
  max-width: none;
  color: inherit;
  font-size: inherit;
  line-height: inherit;
}

/* Three lines of the words, across their paragraphs. */
.text.clamped {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
}

.toggle {
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink-2);
  font: inherit;
  font-size: var(--text-xs);
  font-weight: 500;
  cursor: pointer;
}

.toggle:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
