import { ref, shallowRef, watch, type Ref, type ShallowRef } from 'vue';
import { ApiError } from '../lib/api-error';
import { sleep } from '../lib/time';
import { revision } from './live';
import { MAX_WAIT_MS } from './pageReady';
import { swiping } from './pageTransition';

const KEPT_PAGES = 50; // keys each page data keeps: a session open for days does not pile up every ticket it showed

export interface Resource<T> {
  data: ShallowRef<T | undefined>;
  error: Ref<string | null>;
  notFound: Ref<boolean>; // the server answered 404: the data is dropped, it no longer exists
  loading: Ref<boolean>; // true until the current key has data to show
  reload: () => Promise<void>;
}

// What a page loads, by key, kept from one visit to the next. The navigation to the page fetches it first, as briefly
// as a page waits for its data: the page shows whole and up to date on its first frame, then reloads in place. A
// swipe cannot wait, WebKit shows its page at its next paint: the page shows what it showed last.
export interface PageData<T, K> {
  use: (key: () => K) => Resource<T>; // in the page's setup
  prefetch: (key: K) => Promise<void>; // in its route guards
}

// Loads data for the current key, then reloads it in place on every live change. The previous data
// stays on screen while a reload is in flight or after it fails, so nothing jumps; a new key starts
// from scratch, or from the data it had last when `kept` holds it: a page shown again is whole on its
// first frame (Back to it with a swipe, where nothing hides its loading), then reloads in place.
export function useResource<T>(
  load: () => Promise<T>,
  key: () => unknown = () => null,
  kept?: Map<unknown, T>,
): Resource<T> {
  const data = shallowRef<T>();
  const error = ref<string | null>(null);
  const notFound = ref(false);
  const loading = ref(true);
  let latest = 0;

  async function reload(): Promise<void> {
    const request = ++latest;
    const of = key();
    try {
      const value = await load();
      if (request !== latest) return;
      data.value = value;
      error.value = null;
      notFound.value = false;
      kept?.set(of, value);
    } catch (failure) {
      if (request !== latest) return;
      error.value = failure instanceof Error ? failure.message : String(failure);
      notFound.value = failure instanceof ApiError && failure.status === 404;
      if (notFound.value) {
        data.value = undefined;
        kept?.delete(of);
      }
    } finally {
      if (request === latest) loading.value = false;
    }
  }

  watch(
    key,
    (current) => {
      data.value = kept?.get(current);
      error.value = null;
      notFound.value = false;
      loading.value = data.value === undefined;
      void reload();
    },
    { immediate: true },
  );
  watch(revision, () => void reload());

  return { data, error, notFound, loading, reload };
}

// `K` is null for a page that loads the same thing whatever its address.
export function pageData<T, K = null>(load: (key: K) => Promise<T>): PageData<T, K> {
  const kept = new Kept<T>();
  return {
    use: (key) => useResource(() => load(key()), key, kept),
    prefetch: async (key) => {
      if (swiping()) return;
      const loading = load(key).then(
        (value) => void kept.set(key, value),
        () => undefined,
      );
      await Promise.race([loading, sleep(MAX_WAIT_MS)]);
    },
  };
}

// The data of the pages shown last, the one shown longest ago dropped first.
class Kept<T> extends Map<unknown, T> {
  override set(key: unknown, value: T): this {
    this.delete(key);
    super.set(key, value);
    if (this.size > KEPT_PAGES) this.delete(this.keys().next().value);
    return this;
  }
}
