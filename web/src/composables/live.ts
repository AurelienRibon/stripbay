import { readonly, ref } from 'vue';

// Live updates: the server streams `change` whenever the database changes (UI or CLI writes).
// Views watch `revision` and refetch what they show.

const DEBOUNCE_MS = 150;
const RECONNECT_MS = 3000;

const revisionRef = ref(0);
const connectedRef = ref(true);
let debounce: ReturnType<typeof setTimeout> | undefined;

export const revision = readonly(revisionRef);
export const connected = readonly(connectedRef);

export function startLiveUpdates(): void {
  connect();
}

// Coalesces bursts (a CLI command writes several rows, a UI action also triggers a stream event).
export function requestRefresh(): void {
  clearTimeout(debounce);
  debounce = setTimeout(() => revisionRef.value++, DEBOUNCE_MS);
}

function connect(): void {
  const source = new EventSource('/api/stream');
  source.addEventListener('change', requestRefresh);
  source.addEventListener('open', () => {
    if (!connectedRef.value) requestRefresh(); // changes may have been missed while offline
    connectedRef.value = true;
  });
  source.addEventListener('error', () => {
    connectedRef.value = false;
    // EventSource retries by itself, except after an HTTP error, where it closes for good.
    if (source.readyState === EventSource.CLOSED) setTimeout(connect, RECONNECT_MS);
  });
}
