import { shallowReactive, watch } from 'vue';
import type { EventBrief, PrBrief, TicketBrief } from '../../../src/core/types';
import { ApiError } from '../lib/api-error';
import { fetchAppBriefs, fetchEventBrief, fetchPrBrief, fetchTicketBrief } from '../lib/api';
import { revision } from './live';

// What a reference shows on hover, by what was written: fetched on the first hover, again on the next one after
// the data changed. The last answer stays meanwhile, so a tooltip never goes back to loading.

export const ticketBriefs = briefCache<string, TicketBrief>(fetchTicketBrief);
export const eventBriefs = briefCache<number, EventBrief>(fetchEventBrief);
// By URL. GitHub changes them too: read again on a hover a minute later.
export const prBriefs = briefCache<string, PrBrief>(fetchPrBrief, { maxAgeMs: 60_000 });
// By app key, its tickets, newest first: what completes an id being typed, read again as the next one is typed.
export const appBriefs = briefCache<string, TicketBrief[]>(fetchAppBriefs);

interface BriefCache<K, B> {
  get(key: K): B | null | undefined; // null: nothing by that reference. Undefined: not answered yet.
  failure(key: K): string | null; // why the last read failed, until the next one starts
  load(key: K): void;
}

function briefCache<K, B>(fetchBrief: (key: K) => Promise<B>, { maxAgeMs = Infinity } = {}): BriefCache<K, B> {
  const briefs = shallowReactive(new Map<K, B | null>());
  const failures = shallowReactive(new Map<K, string>());
  const asked = new Map<K, number>(); // when, since the last change of the data
  watch(revision, () => asked.clear());
  return {
    get: (key) => briefs.get(key),
    failure: (key) => failures.get(key) ?? null,
    load(key) {
      const at = asked.get(key);
      if (at !== undefined && Date.now() - at < maxAgeMs) return;
      asked.set(key, Date.now());
      failures.delete(key);
      fetchBrief(key).then(
        (brief) => briefs.set(key, brief),
        (error: unknown) => {
          if (error instanceof ApiError && error.status === 404) {
            briefs.set(key, null);
          } else {
            asked.delete(key); // the next hover asks again
            failures.set(key, error instanceof Error ? error.message : String(error));
          }
        },
      );
    },
  };
}
