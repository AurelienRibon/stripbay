import { computed } from 'vue';
import type { GeneralPatch } from '../../../src/core/types';
import { fetchGeneralSettings, updateGeneralSettings } from '../lib/api';
import { useResource } from './resource';
import { attempt } from './toast';

// The settings of Docket as a whole, shared by the Settings page and the sidebar.
export const general = useResource(fetchGeneralSettings);

// No Anthropic key yet: new tickets stay as typed. The Settings page and its link in the sidebar call for one.
export const anthropicKeyMissing = computed(() => general.data.value?.anthropicKeyHint === null);

// Saves a change to the general settings, then shows them everywhere. False when it failed, a toast says why.
export async function saveGeneral(patch: GeneralPatch): Promise<boolean> {
  const saved = await attempt(() => updateGeneralSettings(patch));
  if (saved) await general.reload();
  return saved !== null;
}
