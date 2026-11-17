import { computed } from 'vue';
import type { AnthropicPatch } from '../../../src/core/types';
import { fetchAnthropicSettings, updateAnthropicSettings } from '../lib/api';
import { useResource } from './resource';
import { attempt } from './toast';

// The Anthropic key of the ticket rewrite, shared by the Settings page and the sidebar.
export const anthropic = useResource(fetchAnthropicSettings);

// No Anthropic key yet: new tickets stay as typed. The Settings page and its link in the sidebar call for one.
export const anthropicKeyMissing = computed(() => anthropic.data.value?.anthropicKeyHint === null);

// Saves the key, then shows it everywhere. False when it failed, a toast says why.
export async function saveAnthropic(patch: AnthropicPatch): Promise<boolean> {
  const saved = await attempt(() => updateAnthropicSettings(patch));
  if (saved) await anthropic.reload();
  return saved !== null;
}
