import { shallowRef } from 'vue';
import type { Artifact, Pin } from '../../../src/core/types';
import { requestRefresh } from '../composables/live';
import { pageData } from '../composables/resource';
import { attempt, showToast } from '../composables/toast';
import { fetchPins, pinArtifact, unpin } from '../lib/api';

// The pins on the page of each app, by its key.
export const appPins = pageData(fetchPins);

// Pins the artifact to the page of its app. The toast says where it went, and takes the owner there.
export async function pinToApp(artifact: Artifact, appName: string): Promise<Pin | null> {
  const pin = await attempt(() => pinArtifact(artifact.id));
  if (!pin) return null;
  showToast(`Pinned to ${appName}`, 'info', `/a/${pin.app}`);
  requestRefresh();
  return pin;
}

// An unpin asked from the tooltip of an artifact, which is gone by the time the owner answers: UnpinPrompt, mounted
// once, confirms it.
export interface UnpinAsk {
  pinId: number;
  title: string;
  appName: string;
  original: string; // the ticket that holds the original
}

export const unpinAsked = shallowRef<UnpinAsk | null>(null);

export function askUnpin(artifact: Artifact, appName: string): void {
  if (artifact.pinId === null) return;
  const title = artifact.caption || artifact.name;
  unpinAsked.value = { pinId: artifact.pinId, title, appName, original: artifact.ticketId };
}

// Deletes the pin and its copy. Resolves to false when it failed (a toast says why).
export async function removePin(pinId: number): Promise<boolean> {
  const removed = await attempt(() => unpin(pinId));
  if (removed) requestRefresh();
  return removed !== null;
}
