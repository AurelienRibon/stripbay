<script setup lang="ts">
import { ref, type Component } from 'vue';
import MarkdownView from '../components/MarkdownView.vue';
import RelTime from '../components/RelTime.vue';
import { useOverflow } from '../composables/overflow';

// Words quoted at the top of a ticket, as a message bubble over who wrote them and when: cut to their first lines,
// with a button to read the rest in the bubble's corner. The owner's on the right, as in a conversation, the
// others' on the left. What follows the time on its line goes in the slot.
defineProps<{
  source: string; // markdown
  ticketId: string;
  who: { label: string; icon: Component };
  at: string;
  mine?: boolean;
  tag?: string;
}>();

const box = ref<HTMLElement>();
const expanded = ref(false);
const overflows = useOverflow(box, expanded);
</script>

<template>
  <component :is="tag ?? 'div'" :class="['quoted', { mine }]">
    <div class="bubble">
      <div ref="box" :class="['text', { clamped: !expanded }]">
        <MarkdownView :source="source" :ticket-id="ticketId" small />
      </div>
      <button v-if="overflows" type="button" class="toggle" :aria-expanded="expanded" @click="expanded = !expanded">
        {{ expanded ? 'Show less' : 'Show more' }}
      </button>
    </div>
    <footer class="who">
      <component :is="who.icon" class="icon" aria-hidden="true" />
      <span class="name">{{ who.label }}</span>
      <RelTime :at="at" />
      <slot />
    </footer>
  </component>
</template>

<style scoped>
.quoted {
  display: flex;
  flex-direction: column;
  align-self: flex-start;
  align-items: flex-start;
  gap: 3px;
  max-width: 82%;
}

.quoted.mine {
  align-self: flex-end;
  align-items: flex-end;
}

/* The tail of the bubble points to its side. As wide as its words, never wider than its side of the banner: a block
   of code, which never wraps, scrolls in it rather than pushing it out of the banner (past its left edge, the
   owner's). */
.bubble {
  display: flex;
  flex-direction: column;
  max-width: 100%;
  padding: 7px 12px 8px;
  border: 1px solid var(--line);
  border-radius: 14px 14px 14px 4px;
  background: var(--surface);
}

.mine .bubble {
  border-radius: 14px 14px 4px 14px;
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

/* Three lines of the words, across their paragraphs. A block of code or a table is no line to count: the height
   of three lines and the gaps of their paragraphs cuts those. */
.text.clamped {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  max-height: calc(3 * 1.55em + 2 * 0.7em);
  overflow: hidden;
}

/* Always in the bottom right corner of the bubble, whatever its side. */
.toggle {
  align-self: flex-end;
  margin-top: 2px;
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
