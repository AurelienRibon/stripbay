<script setup lang="ts">
import { Reply } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { Aside, TicketEvent, TicketSession } from '../../../src/core/types';
import { useHeightMorph } from '../composables/morph';
import { vTooltip } from '../composables/tooltip';
import AsideExchange from './AsideExchange.vue';
import AsideFollowUp from './AsideFollowUp.vue';
import { useAsides } from './asides';
import { sessionLabel } from './sessions';

// A side question of the owner and its follow-ups, oldest first, each with what a copy of the session answered.
// Once the last one has its answer, Follow up opens a field under it, to dig into it: the question joins the thread
// here, asked of the session of the first one (`asked`, absent once the ticket lost it), whose copy reads the thread.
// Offered on the page of the ticket only, where the answer shows.
// The field stays until the question it asked shows in the thread. What takes the place of another (the button, the
// field, the question it asked) fades into it where it stands, and the thread glides to each new height: as the field
// opens and closes, as a question joins and as its answer lands.
const props = defineProps<{ event: TicketEvent; aside: Aside; followUps: TicketEvent[]; asked?: TicketSession }>();

const thread = ref<HTMLElement>();
const offered = useAsides() !== null;
const writing = ref(false);
const sent = ref<number | null>(null); // the follow-up the field asked last

const exchanges = computed(() => [
  { event: props.event, aside: props.aside },
  ...props.followUps.flatMap((event) => (event.aside ? [{ event, aside: event.aside }] : [])),
]);
const last = computed(() => exchanges.value[exchanges.value.length - 1]?.aside ?? props.aside);
const composing = computed(() => writing.value && !props.followUps.some((event) => event.id === sent.value));
const followable = computed(() => offered && !composing.value && last.value.answer !== null && !last.value.asking);
const hint = computed(() => {
  const copy = props.asked ? `a copy of ${sessionLabel(props.asked)}` : 'a copy of the same session';
  return `Asks one more question in this thread: ${copy} answers, from its conversation and this thread. The agent itself is told nothing.`;
});

useHeightMorph(thread, () => [
  composing.value,
  followable.value,
  exchanges.value.map(({ event, aside }) => [event.id, aside.asking, aside.answer !== null, aside.error]),
]);

function open(): void {
  sent.value = null;
  writing.value = true;
}
</script>

<template>
  <div ref="thread" class="aside-thread">
    <TransitionGroup name="swap">
      <AsideExchange
        v-for="exchange in exchanges"
        :key="exchange.event.id"
        :event="exchange.event"
        :aside="exchange.aside"
        :follow-up="exchange.event !== event"
      />
      <AsideFollowUp
        v-if="composing"
        key="writing"
        :ticket-id="event.ticketId"
        :thread="event.id"
        class="writing"
        @asked="sent = $event.id"
        @close="writing = false"
      />
      <button v-else-if="followable" key="follow" type="button" class="follow" v-tooltip="hint" @click="open">
        <Reply aria-hidden="true" />Follow up
      </button>
    </TransitionGroup>
  </div>
</template>

<style scoped>
/* A block: what leaves, taken out of the flow, stays where it stood in it (swap-leave-active), where a flex column
   would put it at its top. */
.aside-thread {
  position: relative;
}

.writing {
  margin-top: 10px;
}

/* Quiet as the fold of an answer: one more question is never what the entry is about. */
.follow {
  display: flex;
  width: fit-content;
  align-items: center;
  gap: 5px;
  margin-top: 8px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink-3);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
}

.follow:hover {
  color: var(--ink-2);
}

.follow svg {
  width: 14px;
  height: 14px;
  stroke-width: 2.2;
}

/* What leaves fades out where it stood, under what comes in its place: evenly, or half of it would pass in a frame. */
.swap-enter-active,
.swap-leave-active {
  transition: opacity 220ms ease-in-out;
}

.swap-enter-from,
.swap-leave-to {
  opacity: 0;
}

.swap-leave-active {
  position: absolute;
  right: 0;
  left: 0;
}
</style>
