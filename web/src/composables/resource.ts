import { ref, shallowRef, watch, type Ref, type ShallowRef } from 'vue';
import { revision } from './live';

export interface Resource<T> {
  data: ShallowRef<T | undefined>;
  error: Ref<string | null>;
  loading: Ref<boolean>; // true until the first answer for the current key
  reload: () => Promise<void>;
}

// Loads data for the current key, then reloads it in place on every live change. The previous data
// stays on screen while a reload is in flight, so nothing jumps; a new key starts from scratch.
export function useResource<T>(load: () => Promise<T>, key: () => unknown = () => null): Resource<T> {
  const data = shallowRef<T>();
  const error = ref<string | null>(null);
  const loading = ref(true);
  let latest = 0;

  async function reload(): Promise<void> {
    const request = ++latest;
    try {
      const value = await load();
      if (request !== latest) return;
      data.value = value;
      error.value = null;
    } catch (failure) {
      if (request !== latest) return;
      error.value = failure instanceof Error ? failure.message : String(failure);
    } finally {
      if (request === latest) loading.value = false;
    }
  }

  watch(
    key,
    () => {
      data.value = undefined;
      error.value = null;
      loading.value = true;
      void reload();
    },
    { immediate: true },
  );
  watch(revision, () => void reload());

  return { data, error, loading, reload };
}
