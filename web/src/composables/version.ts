import { readonly, ref } from 'vue';

// The server names the build of the UI it serves on the live stream. When that name changes, this page
// runs an older build: it never reloads by itself, the sidebar offers the reload until the owner takes it.
// Composer drafts survive the reload (drafts.ts).

let loaded: string | null = null; // the build this page was served from: the first one named
const pendingRef = ref(false);

// A new build is in service and the page waits for the owner to reload.
export const reloadPending = readonly(pendingRef);

export function onUiVersion(version: string): void {
  if (!version) return; // the UI is being replaced: the next event names it
  loaded ??= version;
  if (version !== loaded) pendingRef.value = true;
}

export function reloadNow(): void {
  window.location.reload();
}
