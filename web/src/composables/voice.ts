import { computed } from 'vue';
import { fetchVoiceSettings } from '../lib/api';
import { useResource } from './resource';

// The voice settings, shared by the Settings page and every dictation button.
export const voice = useResource(fetchVoiceSettings);

// Dictation needs a Mistral key: without one, the text fields show no microphone.
export const voiceReady = computed(() => Boolean(voice.data.value?.keyHint));
