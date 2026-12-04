<script setup lang="ts">
import { computed } from 'vue';
import type { TicketDetail, TicketEvent } from '../../../src/core/types';
import { inReplyTo } from './inReplyTo';
import QuotedEvent from './QuotedEvent.vue';

// What the agent answers with `handover`, quoted above it as a conversation, oldest first: the owner's words on the
// right, the others' on the left, then a line before the agent's answer. Renders nothing when nothing was asked.
const props = defineProps<{ ticket: TicketDetail; handover: TicketEvent }>();

const asked = computed(() => inReplyTo(props.ticket, props.handover));
</script>

<template>
  <ul v-if="asked.length" class="in-reply-to" aria-label="In reply to">
    <QuotedEvent v-for="event in asked" :key="event.id" :event="event" />
  </ul>
</template>

<style scoped>
.in-reply-to {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 2px 0 4px;
  padding-bottom: 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--tone) 20%, transparent);
  list-style: none;
}
</style>
