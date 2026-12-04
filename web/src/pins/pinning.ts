import type { Artifact, Pin } from '../../../src/core/types';
import { requestRefresh } from '../composables/live';
import { attempt, showToast } from '../composables/toast';
import { pinArtifact, unpin } from '../lib/api';

// Pins the artifact to the page of its app. The toast says where it went, and takes the owner there.
export async function pinToApp(artifact: Artifact, appName: string): Promise<Pin | null> {
  const pin = await attempt(() => pinArtifact(artifact.id));
  if (!pin) return null;
  showToast(`Pinned to ${appName}`, 'info', `/a/${pin.app}`);
  requestRefresh();
  return pin;
}

// Deletes the pin and its copy. Resolves to false when it failed (a toast says why).
export async function removePin(pinId: number): Promise<boolean> {
  const removed = await attempt(() => unpin(pinId));
  if (removed) requestRefresh();
  return removed !== null;
}
