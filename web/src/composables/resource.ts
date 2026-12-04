import { ref, shallowRef, watch, type Ref, type ShallowRef } from 'vue';
import { ApiError } from '../lib/api-error';
import { revision } from './live';

export interface Resource<T> {
  data: ShallowRef<T | undefined>;
  error: Ref<string | null>;
  notFound: Ref<boolean>; // the server answered 404: the data is dropped, it no longer exists
  loading: Ref<boolean>; // true until the current key has data to show
  reload: () => Promise<void>;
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
