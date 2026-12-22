<script setup lang="ts">
import { TerminalSquare } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import { deletedAgents } from '../../../src/core/delete-agent-rules';
import { isOpenRequest } from '../../../src/core/request-rules';
import type { Artifact, TicketDetail, TicketSession } from '../../../src/core/types';
import AnswerBox from '../components/AnswerBox.vue';
import ReviewActions from '../components/ReviewActions.vue';
import { useLeaveTicket } from '../composables/leave';
import { useAgentTicker } from './agentTicker';
import AgentTicker from './AgentTicker.vue';
import { followUpsByThread } from './asides';
import { awaitedEvent } from './awaitedEvent';
import { foldAway, unfold } from './fold';
import RequestReply from './RequestReply.vue';
import { deliveries, sessionLabel } from './sessions';
import TimelineEntry from './TimelineEntry.vue';

// The ticket's story, oldest first. A divider marks each time another agent session takes over, entries
// that arrive live are briefly highlighted, and each of the owner's words says which sessions it reached.
// A side question of his names the session whose copy answers it, and carries its follow-ups: they read in its thread.
// A ticket in review carries its review actions under its latest summary too, where the owner ends reading it, and
// a blocked one its answer box under its latest question: framed, unlike those he already answered.
// A request still calling for the owner carries the way to end it, as in the banner at the top of the ticket.
// While an agent is at work on the ticket, in doing or not, a ticker at the bottom says what it does now.
// What comes in or goes, an entry or the box under one, unfolds or folds away: the page glides, following its end.
const props = defineProps<{ ticket: TicketDetail }>();
const emit = defineEmits<{ media: [artifact: Artifact]; report: [artifact: Artifact] }>();
const leave = useLeaveTicket();

const fresh = ref(new Set<number>());
let known: Set<number> | null = null;

watch(
  () => props.ticket.events,
  (events) => {
    const ids = new Set(events.map((event) => event.id));
    if (known) fresh.value = new Set([...ids].filter((id) => !known?.has(id)));
    known = ids;
  },
  { immediate: true },
);

const awaitedId = computed(() => awaitedEvent(props.ticket)?.id ?? null);

const { session: working } = useAgentTicker();

const rows = computed(() => {
  const { events, sessions } = props.ticket;
  const byId = new Map(sessions.map((session) => [session.sessionId, session]));
  const deleted = deletedAgents(events);
  const delivered = deliveries(events, sessions);
  const followUps = followUpsByThread(events);
  let current: string | null = null;
  return events.flatMap((event) => {
    if (event.aside?.follows) return [];
    const takesOver = event.author === 'agent' && event.sessionId !== null && event.sessionId !== current;
    if (takesOver) current = event.sessionId;
    const session = takesOver && event.sessionId ? (byId.get(event.sessionId) ?? null) : null;
    return {
      event,
      divider: takesOver ? dividerLabel(event.sessionId, session, deleted) : null,
      branch: session?.branch,
      delivery: delivered.get(event.id),
      asked: event.aside ? byId.get(event.aside.sessionId) : undefined,
      followUps: followUps.get(event.id),
    };
  });
});

function dividerLabel(
  sessionId: string | null,
  session: TicketSession | null,
  deleted: ReadonlyMap<string, string>,
): string {
  if (session) return sessionLabel(session);
  return sessionId ? (deleted.get(sessionId) ?? sessionId.slice(0, 8)) : 'Unknown session';
}
</script>

<template>
  <ol class="timeline">
    <TransitionGroup :css="false" @enter="unfold" @leave="foldAway">
      <template v-for="row in rows" :key="row.event.id">
        <li v-if="row.divider" class="divider">
          <span class="divider-icon" aria-hidden="true"><TerminalSquare /></span>
          <span class="divider-text">
            Session <strong>{{ row.divider }}</strong>
            <span v-if="row.branch" class="mono branch">{{ row.branch }}</span>
          </span>
        </li>
        <TimelineEntry
          :event="row.event"
          :awaited="row.event.id === awaitedId"
          :delivery="row.delivery"
          :asked="row.asked"
          :follow-ups="row.followUps"
          :class="{ fresh: fresh.has(row.event.id) }"
          @media="emit('media', $event)"
          @report="emit('report', $event)"
        >
          <Transition :css="false" @enter="unfold" @leave="foldAway">
            <AnswerBox
              v-if="row.event.id === awaitedId && ticket.status === 'blocked'"
              :ticket="ticket"
              class="actions"
            />
            <ReviewActions v-else-if="row.event.id === awaitedId" :ticket="ticket" :leave="leave" class="actions" />
            <RequestReply v-else-if="isOpenRequest(row.event)" :ticket="ticket" :request="row.event" class="reply" />
          </Transition>
        </TimelineEntry>
      </template>
    </TransitionGroup>
    <AgentTicker v-if="working" :key="working.sessionId" />
  </ol>
</template>

<style scoped>
.timeline {
  margin: 0;
  padding: 0;
  list-style: none;
}

.divider {
  position: relative;
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr);
  gap: 14px;
  align-items: center;
  padding-bottom: var(--s4);
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.divider::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 12.5px;
  width: 1px;
  background: var(--line);
}

.divider-icon {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  height: 22px;
  background: var(--canvas);
}

.divider-icon svg {
  width: 15px;
  height: 15px;
}

.divider-text {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.divider-text strong {
  color: var(--ink-2);
  font-weight: 600;
}

.branch {
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  background: color-mix(in srgb, var(--ink) 6%, transparent);
  font-size: 11.5px;
}

.actions {
  margin-top: var(--s4);
}

.reply {
  margin-top: var(--s3);
}

/* The light of an entry, for the moment it is lit: when it comes in live, or when a link lands on it
   (revealEvent.ts). A tint under its text and a ring around it, on a layer of its own whose opacity only fades. */
.entry > :deep(.content),
.system {
  position: relative;
  isolation: isolate;
}

.entry > :deep(.content)::after,
.system::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--accent-soft);
  box-shadow: 0 0 0 6px var(--accent-soft);
  opacity: 0;
}

/* The panels (TimelineEntry.vue) keep their 1px border in sight: the light covers it and draws it again, its ring
   starting outside it. */
.framed > :deep(.content)::after {
  inset: -1px;
  border: inherit;
}

.fresh > :deep(.content)::after {
  animation: fresh 2.6s var(--ease-out);
}

@keyframes fresh {
  from {
    opacity: 1;
  }
}
</style>
