import { readonly, ref } from 'vue';

// The server names the build of the UI it serves on the live stream. When that name changes, this page
// runs an older build: it reloads, but never under the owner's fingers. It waits while a text field has
// the focus, a dialog is open or an editor holds unsaved text (`data-unsaved`). Composer drafts survive
// the reload (drafts.ts).

const RETRY_MS = 3000;

let loaded: string | null = null; // the build this page was served from: the first one named
const pendingRef = ref(false);

// A new build is in service and the page waits for a quiet moment to reload.
export const reloadPending = readonly(pendingRef);

export function onUiVersion(version: string): void {
  if (!version) return; // the UI is being replaced: the next event names it
  loaded ??= version;
  if (version === loaded || pendingRef.value) return;
  pendingRef.value = true;
  document.addEventListener('focusout', () => setTimeout(reloadWhenQuiet));
  setInterval(reloadWhenQuiet, RETRY_MS);
  reloadWhenQuiet();
}

export function reloadNow(): void {
  window.location.reload();
}

function reloadWhenQuiet(): void {
  if (!isEditing()) reloadNow();
}

function isEditing(): boolean {
  const focused = document.activeElement;
  const typing = focused instanceof HTMLElement && focused.matches(TEXT_FIELDS);
  return typing || document.querySelector('dialog[open], [data-unsaved]') !== null;
}

const TEXT_FIELDS = 'textarea, input:not([type=checkbox], [type=radio], [type=color], [type=file], [type=button])';
