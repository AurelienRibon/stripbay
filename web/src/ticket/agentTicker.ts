import { computed, inject, onUnmounted, provide, ref, type ComputedRef, type InjectionKey } from 'vue';
import type { AgentWords, TicketDetail, TicketSession } from '../../../src/core/types';
import { holdPage } from '../composables/pageReady';
import { useResource } from '../composables/resource';
import { fetchSessionActivity } from '../lib/api';
import { tickerLines, type TickerLine } from '../lib/ticker';
import { workingSession } from './sessions';

// What the agent at work on the ticket does now, for the ticker at the bottom of the timeline and its copy in the
// card of the agent, and the last words it wrote, for the banner at the top. Read once for all from its transcript
// every few seconds: the agent reports nothing for it.
export interface AgentTicker {
  session: ComputedRef<TicketSession | null>; // the session at work on the ticket, if any
  lines: ComputedRef<TickerLine[]>;
  said: ComputedRef<AgentWords | null>; // the last words of that session in its conversation
  goToEnd: () => void; // down to the ticker at the bottom, following from there
}

const KEY: InjectionKey<AgentTicker> = Symbol('agent-ticker');
const POLL_MS = 2000;

// For the ticket page, as long as it shows a ticket.
export function provideAgentTicker(ticket: () => TicketDetail | undefined, goToEnd: () => void): AgentTicker {
  const session = computed(() => {
    const current = ticket();
    return current ? workingSession(current.sessions) : null;
  });
  const { data, loading, reload } = useResource(
    () =>
      session.value ? fetchSessionActivity(session.value.ticketId, session.value.sessionId) : Promise.resolve(null),
    () => session.value?.sessionId,
  );
  // The page comes in with what the agent does: the card of the agent is whole on its first frame.
  holdPage(() => !loading.value);
  const now = ref(Date.now());
  // A tab in the background reads nothing: it catches up when shown again.
  const poll = () => {
    if (session.value && !document.hidden) void reload();
  };
  const timers = [setInterval(() => (now.value = Date.now()), 1000), setInterval(poll, POLL_MS)];
  onUnmounted(() => timers.forEach(clearInterval));

  const lines = computed(() => {
    const current = ticket();
    if (!data.value || !session.value || !current) return [];
    return tickerLines(data.value, session.value.listening, lastMessageAt(current), now.value);
  });
  const said = computed(() => (session.value ? (data.value?.said ?? null) : null));
  const ticker = { session, lines, said, goToEnd };
  provide(KEY, ticker);
  return ticker;
}

export function useAgentTicker(): AgentTicker {
  const ticker = inject(KEY);
  if (!ticker) throw new Error('The agent ticker is only on the ticket page');
  return ticker;
}

function lastMessageAt(ticket: TicketDetail): string {
  return ticket.events.at(-1)?.createdAt ?? ticket.createdAt;
}
