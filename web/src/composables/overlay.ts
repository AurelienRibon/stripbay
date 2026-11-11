import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';

// Overlays (new ticket, lightbox, report) live in the query string: they survive a reload, can be
// linked to, and closing one never adds a history entry.
export function useOverlay(name: string) {
  const route = useRoute();
  const router = useRouter();
  const value = computed(() => {
    const raw = route.query[name];
    return typeof raw === 'string' ? raw : null;
  });

  function open(next = '1'): void {
    void router.replace({ query: { ...route.query, [name]: next } });
  }

  function close(): void {
    const query = { ...route.query };
    delete query[name];
    void router.replace({ query });
  }

  return { value, open, close };
}
