<script setup lang="ts">
import { computed } from 'vue';
import type { TicketDetail } from '../../../src/core/types';
import EntryComposer from '../components/EntryComposer.vue';
import MarkdownView from '../components/MarkdownView.vue';
import RelTime from '../components/RelTime.vue';
import ReviewActions from '../components/ReviewActions.vue';
import StatusIcon from '../components/StatusIcon.vue';

// What the owner has to do on this ticket, at the top: answer the question, or review the work.
const props = defineProps<{ ticket: TicketDetail }>();

const blocked = computed(() => props.ticket.status === 'blocked');
const pivot = computed(
  () => props.ticket.events.findLast((event) => event.kind === (blocked.value ? 'question' : 'summary')) ?? null,
);
</script>

<template>
  <section :class="['banner', blocked ? 'tone-amber' : 'tone-violet']">
    <header class="head">
      <StatusIcon :status="ticket.status" />
      <span class="label">{{ blocked ? 'Waiting for your answer' : 'Ready for your review' }}</span>
      <RelTime v-if="pivot" :at="pivot.createdAt" class="time" />
    </header>

    <template v-if="blocked">
      <p v-if="pivot" class="title">{{ pivot.title }}</p>
      <MarkdownView v-if="pivot?.body" :source="pivot.body" small />
      <EntryComposer
        :ticket-id="ticket.id"
        submit-label="Answer"
        placeholder="Your answer. The ticket goes back to todo so an agent can pick it up."
        then="todo"
        require-text
        :rows="2"
        class="composer"
      />
    </template>

    <template v-else>
      <a v-if="pivot" :href="`#e-${pivot.id}`" class="title link">{{ pivot.title }}</a>
      <ReviewActions :ticket-id="ticket.id" class="actions" />
    </template>
  </section>
</template>

<style scoped>
.banner {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 16px 16px;
  border: 1px solid color-mix(in srgb, var(--tone) 22%, transparent);
  border-radius: var(--radius-md);
  background: var(--tone-soft);
}

.head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--text-sm);
}

.label {
  color: var(--tone);
  font-weight: 600;
}

.time {
  margin-left: auto;
  color: var(--ink-3);
}

.title {
  font-size: var(--text-lg);
  font-weight: 600;
  line-height: 1.4;
}

.link:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
  text-decoration-color: color-mix(in srgb, var(--tone) 50%, transparent);
}

.composer {
  margin-top: 4px;
}

.actions {
  margin-top: -2px;
}
</style>
