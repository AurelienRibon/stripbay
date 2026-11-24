import { h, onBeforeUnmount, watch, type Ref, type WatchSource } from 'vue';
import { useRouter } from 'vue-router';
import { parseEventRef } from '../../../src/core/event-refs';
import { parsePrUrl } from '../../../src/core/pr-rules';
import EventTip from '../components/EventTip.vue';
import PrTip from '../components/PrTip.vue';
import TicketTip from '../components/TicketTip.vue';
import type { RefSources } from '../lib/refs';
import { appOfTicketId } from './apps';
import { eventBriefs, prBriefs, ticketBriefs } from './briefs';
import { visibleTicketPrefixes } from './privacy';
import { hideTooltipFor, showTooltipFor, shownTooltip, type TooltipContent } from './tooltip';

// What the references of a text can point to. Written on a ticket, #12 is the pull request 12 of its app's
// repository.
export function refSourcesOf(ticketId: string | undefined): RefSources {
  return {
    ticketPrefixes: visibleTicketPrefixes.value,
    pullsUrl: (ticketId && appOfTicketId(ticketId)?.pullsUrl) || null,
  };
}

// The links of a text rendered under `root`, its references linked (lib/refs.ts). A link inside the app (a ticket
// id, an event id) navigates without reloading the page. A ticket id shows the ticket's title and state on hover,
// an event id what the event says, any link to a pull request what GitHub says of it. A new `content` replaces
// the links: the tooltip shown for one goes with them.
export function useRefLinks(root: Readonly<Ref<HTMLElement | undefined>>, content: WatchSource) {
  const router = useRouter();

  watch(content, hideOwnTooltip);
  onBeforeUnmount(hideOwnTooltip);

  // A modified click opens the link as usual.
  function followLink(event: MouseEvent): void {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    const href = link?.getAttribute('href') ?? '';
    const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (!href.startsWith('/') || href.startsWith('//') || modified) return;
    event.preventDefault();
    void router.push(href);
  }

  function showTip(event: Event): void {
    const ref = hoverRefOf(event.target);
    if (!ref) return;
    if (event.type === 'focusin' && !ref.matches(':focus-visible')) return;
    showTooltipFor(ref, refTip(ref));
  }

  function hideTip(event: FocusEvent | MouseEvent): void {
    const ref = hoverRefOf(event.target);
    if (ref && !(event.relatedTarget instanceof Node && ref.contains(event.relatedTarget))) hideTooltipFor(ref);
  }

  function hideOwnTooltip(): void {
    const anchor = shownTooltip.value?.anchor;
    if (anchor && root.value?.contains(anchor)) hideTooltipFor(anchor);
  }

  return { followLink, showTip, hideTip };
}

// A ticket id, an event id or a link to a pull request: the references that tell more on hover.
function hoverRefOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const ref = target.closest<HTMLElement>('a.ticket-ref, a.event-ref');
  if (ref) return ref;
  const link = target.closest('a');
  return link && prUrlOf(link) ? link : null;
}

// What a reference shows, asked of the server as the pointer reaches it.
function refTip(ref: HTMLElement): TooltipContent {
  const id = ref.textContent ?? '';
  const eventId = ref.matches('.event-ref') ? parseEventRef(id) : null;
  if (eventId !== null) {
    eventBriefs.load(eventId);
    return () => [h(EventTip, { id: eventId })];
  }
  const prUrl = ref instanceof HTMLAnchorElement ? prUrlOf(ref) : null;
  if (prUrl) {
    prBriefs.load(prUrl);
    return () => [h(PrTip, { url: prUrl })];
  }
  ticketBriefs.load(id);
  return () => [h(TicketTip, { id })];
}

function prUrlOf(link: HTMLAnchorElement): string | null {
  return parsePrUrl(link.getAttribute('href') ?? '')?.url ?? null;
}
