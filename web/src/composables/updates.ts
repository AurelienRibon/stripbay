import { ref } from 'vue';
import { checkUpdateNow, fetchNewVersion, fetchUpdateStatus } from '../lib/api';
import { useResource } from './resource';
import { attempt } from './toast';

// Where the server stands with origin/main, shared by the sidebar's notice and the Settings page.
export const updateStatus = useResource(fetchUpdateStatus);

// The version of Stripbay.app newer than this one, out on the feed it updates itself from.
export const newVersion = useResource(fetchNewVersion);

// While the owner's check runs.
export const checkingUpdates = ref(false);

// Checks origin/main now, then shows its outcome everywhere. A toast says why when it failed.
export async function checkUpdates(): Promise<void> {
  checkingUpdates.value = true;
  try {
    await attempt(checkUpdateNow);
    await updateStatus.reload();
  } finally {
    checkingUpdates.value = false;
  }
}
