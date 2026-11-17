import { shallowReactive, watch } from 'vue';
import type { EventBrief, TicketBrief } from '../../../src/core/types';
import { ApiError } from '../lib/api-error';
import { fetchEventBrief, fetchTicketBrief } from '../lib/api';
import { revision } from './live';

// What a reference shows on hover, by what was written: fetched on the first hover, again on the next one after
// the data changed. The last answer stays meanwhile, so a tooltip never goes back to loading.

export const ticketBriefs = briefCache<string, TicketBrief>(fetchTicketBrief);
export const eventBriefs = briefCache<number, EventBrief>(fetchEventBrief);

interface BriefCache<K, B> {
  get(key: K): B | null | undefined; // null: nothing by that reference. Undefined: not answered yet.
  load(key: K): void;
}

function briefCache<K, B>(fetchBrief: (key: K) => Promise<B>): BriefCache<K, B> {
  const briefs = shallowReactive(new Map<K, B | null>());
  const fresh = new Set<K>(); // asked since the last change of the data
  watch(revision, () => fresh.clear());
  return {
    get: (key) => briefs.get(key),
    load(key) {
      if (fresh.has(key)) return;
      fresh.add(key);
      fetchBrief(key).then(
        (brief) => briefs.set(key, brief),
        (error: unknown) => {
          if (error instanceof ApiError && error.status === 404) briefs.set(key, null);
          else fresh.delete(key); // the server did not answer: the next hover asks again
        },
      );
    },
  };
}
