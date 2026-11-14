import { join } from 'node:path';
import { envFileValue, setEnvFileValue } from './config';
import { DocketError } from './errors';
import { VOICE_MODELS, type VoiceModel, type VoicePatch, type VoiceSettings } from './types';

// Voice dictation: the browser records, the server has Mistral write it down. The key and the model live in
// <home>/.env, next to the Anthropic key and out of the database backups. They are read at each use, so a change
// applies at once.

// Turns a recording into text, or throws a DocketError that says why it could not. The vocabulary lists words to
// spell right: the names Docket knows that no dictionary does.
export type Transcriber = (audio: File, vocabulary: string[]) => Promise<string>;

// Fast, cheap and good at French.
export const DEFAULT_VOICE_MODEL: VoiceModel = 'voxtral-mini-transcribe-3';

const KEY = 'MISTRAL_API_KEY';
const MODEL = 'MISTRAL_TRANSCRIBE_MODEL';
const HINT_LENGTH = 4;

export function voiceSettings(home: string): VoiceSettings {
  const key = mistralApiKey(home);
  return { model: voiceModel(home), keyHint: key ? key.slice(-HINT_LENGTH) : null };
}

export function updateVoiceSettings(home: string, patch: VoicePatch): VoiceSettings {
  const { apiKey } = patch;
  if (apiKey !== undefined) setEnvFileValue(envFile(home), KEY, apiKey === null ? null : checkedKey(apiKey));
  if (patch.model !== undefined) setEnvFileValue(envFile(home), MODEL, patch.model);
  return voiceSettings(home);
}

export function mistralApiKey(home: string): string | null {
  return envFileValue(envFile(home), KEY);
}

// The model chosen, else the default, also when the one written by hand is unknown.
export function voiceModel(home: string): VoiceModel {
  const written = envFileValue(envFile(home), MODEL);
  return VOICE_MODELS.find((model) => model === written) ?? DEFAULT_VOICE_MODEL;
}

// The key goes in the .env file as it is: one word, nothing a quote or a comment could break.
function checkedKey(key: string): string {
  const trimmed = key.trim();
  if (!/^[\w.-]+$/.test(trimmed)) throw new DocketError('invalid', 'This does not look like a Mistral API key');
  return trimmed;
}

function envFile(home: string): string {
  return join(home, '.env');
}
