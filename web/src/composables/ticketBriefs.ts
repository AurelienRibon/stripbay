import { shallowReactive, watch } from 'vue';
import type { TicketBrief } from '../../../src/core/types';
import { ApiError } from '../lib/api-error';
import { fetchTicketBrief } from '../lib/api';
import { revision } from './live';

// What a ticket reference shows on hover, by the id written: fetched on the first hover, again on the next one
// after the data changed. The last answer stays meanwhile, so a tooltip never goes back to loading.

// null: no such ticket. Absent: not answered yet.
const briefs = shallowReactive(new Map<string, TicketBrief | null>());
const fresh = new Set<string>(); // asked since the last change of the data

watch(revision, () => fresh.clear());

export function ticketBrief(id: string): TicketBrief | null | undefined {
  return briefs.get(id);
}

export function loadTicketBrief(id: string): void {
  if (fresh.has(id)) return;
  fresh.add(id);
  fetchTicketBrief(id).then(
    (brief) => briefs.set(id, brief),
    (error: unknown) => {
      if (error instanceof ApiError && error.status === 404) briefs.set(id, null);
      else fresh.delete(id); // the server did not answer: the next hover asks again
    },
  );
}
