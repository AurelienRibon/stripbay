<script setup lang="ts">
import { User } from 'lucide-vue-next';
import { computed, type Component } from 'vue';
import type { Author, TicketEvent } from '../../../src/core/types';
import BrandMark from '../components/BrandMark.vue';
import ClaudeMark from '../components/ClaudeMark.vue';
import { entryMarkdown } from '../lib/entry';
import QuoteBubble from './QuoteBubble.vue';

// One thing the agent was asked, as a message bubble over who asked and when. A comment reads whole, what Stripbay
// read on a pull request by its title.
const props = defineProps<{ event: TicketEvent }>();

const source = computed(() => (props.event.kind === 'comment' ? entryMarkdown(props.event) : props.event.title));
</script>

<script lang="ts">
const WHO: Record<Author, { label: string; icon: Component }> = {
  user: { label: 'You', icon: User },
  agent: { label: 'Agent of another ticket', icon: ClaudeMark },
  stripbay: { label: 'Stripbay', icon: BrandMark },
};
</script>

<template>
  <QuoteBubble
    tag="li"
    :source="source"
    :ticket-id="event.ticketId"
    :who="WHO[event.author]"
    :at="event.createdAt"
    :mine="event.author === 'user'"
  />
</template>
