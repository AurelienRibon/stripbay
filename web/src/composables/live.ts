import { readonly, ref } from 'vue';
import { onUiVersion } from './version';

// Live updates: the server streams `change` whenever the database changes (UI or CLI writes).
// Views watch `revision` and refetch what they show.
//
// A stream holds one of the few connections a browser allows per host over HTTP/1.1, and `stripbay open`
// opens a tab each time: only visible tabs keep theirs, a tab coming back refreshes and reconnects.

const DEBOUNCE_MS = 150;
const RECONNECT_MS = 3000;

const revisionRef = ref(0);
const connectedRef = ref(true);
let debounce: ReturnType<typeof setTimeout> | undefined;
let reconnect: ReturnType<typeof setTimeout> | undefined;
let source: EventSource | null = null;

export const revision = readonly(revisionRef);
export const connected = readonly(connectedRef);

export function startLiveUpdates(): void {
  document.addEventListener('visibilitychange', onVisibilityChange);
  if (!document.hidden) connect();
}

// Coalesces bursts (a CLI command writes several rows, a UI action also triggers a stream event).
export function requestRefresh(): void {
  clearTimeout(debounce);
  debounce = setTimeout(() => revisionRef.value++, DEBOUNCE_MS);
}

function onVisibilityChange(): void {
  if (document.hidden) {
    disconnect();
  } else {
    connect();
    requestRefresh(); // changes made while hidden were not streamed
  }
}

function connect(): void {
  if (source) return;
  const stream = new EventSource('/api/stream');
  source = stream;
  stream.addEventListener('change', requestRefresh);
  stream.addEventListener('version', (event) => onUiVersion(event.data));
  stream.addEventListener('open', () => {
    if (!connectedRef.value) requestRefresh(); // changes may have been missed while offline
    connectedRef.value = true;
  });
  stream.addEventListener('error', () => {
    connectedRef.value = false;
    // EventSource retries by itself, except after an HTTP error, where it closes for good.
    if (stream.readyState !== EventSource.CLOSED) return;
    source = null;
    reconnect = setTimeout(connect, RECONNECT_MS);
  });
}

function disconnect(): void {
  clearTimeout(reconnect);
  source?.close();
  source = null;
}
