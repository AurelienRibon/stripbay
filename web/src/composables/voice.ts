import { computed } from 'vue';
import { VOICE_MODEL_PROVIDERS, type VoicePatch } from '../../../src/core/types';
import { fetchVoiceSettings, updateVoiceSettings } from '../lib/api';
import { useResource } from './resource';
import { attempt } from './toast';

// The voice settings, shared by the Settings page and every dictation button.
export const voice = useResource(fetchVoiceSettings);

// Dictation needs the key of the chosen model's provider: without it, the text fields show no microphone.
export const voiceReady = computed(() => {
  const settings = voice.data.value;
  return Boolean(settings && settings.keyHints[VOICE_MODEL_PROVIDERS[settings.model]]);
});

// Saves a change to the voice settings, then shows them everywhere. False when it failed, a toast says why.
export async function saveVoice(patch: VoicePatch): Promise<boolean> {
  const saved = await attempt(() => updateVoiceSettings(patch));
  if (saved) await voice.reload();
  return saved !== null;
}
