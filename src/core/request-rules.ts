import type { TicketEvent } from './types';

// What tells a request and its end apart in a timeline, for the core, the CLI and the UI alike.

const HANDLED = 'Request handled: ';

// A request still calling for the owner.
export function isOpenRequest(event: TicketEvent): boolean {
  return event.kind === 'request' && event.handled === null;
}

// The title of the system event that journals the end of a request.
export function handledTitle(request: TicketEvent): string {
  return `${HANDLED}${request.title}`;
}

// The title of the request an event says was handled, null for any other event.
export function handledRequestTitle(event: TicketEvent): string | null {
  return event.kind === 'system' && event.title.startsWith(HANDLED) ? event.title.slice(HANDLED.length) : null;
}
