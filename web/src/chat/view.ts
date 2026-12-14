import { computed, onBeforeUnmount, onMounted, ref, watch, type ComputedRef, type Ref } from 'vue';
import { useRoute } from 'vue-router';
import type { ChatPage, ChatView } from '../../../src/core/types';
import { placedTicketOf } from '../app/place';
import { apps } from '../composables/apps';

// What the owner has on screen, as the agent of the chat is told with each message.
export interface SeenView {
  view: ChatView;
  label: string; // "STORM-69", "STORM", "Overview"
}

const PAGE_LABELS: Record<Exclude<ChatPage, 'app' | 'ticket'>, string> = {
  overview: 'Overview',
  agents: 'Agents',
  journal: 'Journal',
  settings: 'Settings',
};

// Null on a page that is about nothing: a wrong address.
export function useSeenView(): ComputedRef<SeenView | null> {
  const route = useRoute();
  return computed(() => {
    const { name } = route;
    // A ticket beside the list of its app is the one he looks at.
    const placed = placedTicketOf(route);
    if (name === 'ticket' || placed) {
      const ticketId = placed ?? String(route.params.ticketId).toUpperCase();
      return { view: { page: 'ticket', ticketId }, label: ticketId };
    }
    if (name === 'app') {
      const key = String(route.params.appKey);
      return { view: { page: 'app', app: key }, label: apps.data.value?.find((app) => app.key === key)?.name ?? key };
    }
    if (name === 'overview' || name === 'agents' || name === 'journal' || name === 'settings') {
      return { view: { page: name }, label: PAGE_LABELS[name] };
    }
    return null;
  });
}

// The text the owner selected on the page, kept while he writes about it: clicking into the chat takes the
// selection off the page, not from here. Selecting inside the chat changes nothing. Another page, or a click that
// selects nothing on this one, forgets it.
export function usePageSelection(panel: Ref<HTMLElement | undefined>): Ref<string> {
  const route = useRoute();
  const selected = ref('');

  function onSelectionChange(): void {
    const selection = document.getSelection();
    const inChat = (node: Node | null | undefined) => !!node && !!panel.value?.contains(node);
    if (inChat(selection?.anchorNode) || inChat(document.activeElement)) return;
    selected.value = selection?.toString().trim() ?? '';
  }

  onMounted(() => document.addEventListener('selectionchange', onSelectionChange));
  onBeforeUnmount(() => document.removeEventListener('selectionchange', onSelectionChange));
  watch(
    () => route.path,
    () => (selected.value = ''),
  );
  return selected;
}
