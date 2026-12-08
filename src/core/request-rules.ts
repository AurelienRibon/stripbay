import type { RequestVerdict, TicketEvent } from './types';

// What tells a request and its end apart in a timeline, for the core, the CLI and the UI alike.

// How a request ended: handled, or with the owner's verdict on a call auto mode refused.
export type RequestEnding = 'handled' | RequestVerdict;

const ENDINGS: Record<RequestEnding, string> = {
  handled: 'Request handled: ',
  allowed: 'Request allowed: ',
  refused: 'Request refused: ',
};

// A request still calling for the owner.
export function isOpenRequest(event: TicketEvent): boolean {
  return event.kind === 'request' && event.handled === null;
}

// What a request asks, as the owner reads it: a call auto mode refused is told in the words of the language model
// that explained it, once it did. The agent goes by the title.
export function requestHeadline(event: TicketEvent): string {
  return event.denied?.explanation?.summary ?? event.title;
}

// The title of the system event that journals the end of a request.
export function endedTitle(request: TicketEvent, ending: RequestEnding): string {
  return `${ENDINGS[ending]}${request.title}`;
}

// The request an event says ended, and how. Null for any other event.
export function endedRequest(
  event: Pick<TicketEvent, 'kind' | 'title'>,
): { title: string; ending: RequestEnding } | null {
  if (event.kind !== 'system') return null;
  for (const ending of ['handled', 'allowed', 'refused'] as const) {
    const prefix = ENDINGS[ending];
    if (event.title.startsWith(prefix)) return { title: event.title.slice(prefix.length), ending };
  }
  return null;
}
