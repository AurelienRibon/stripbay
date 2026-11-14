import { join } from 'node:path';
import { envFileValue, setEnvFileValue } from './config';
import { DocketError } from './errors';
import {
  VOICE_MODELS,
  VOICE_PROVIDER_NAMES,
  VOICE_PROVIDERS,
  type VoiceModel,
  type VoicePatch,
  type VoiceProvider,
  type VoiceSettings,
} from './types';

// Voice dictation: the browser records, the server has the chosen model write it down, on its provider's key. The
// keys, the model and the owner's keywords live in <home>/.env, next to the Anthropic key and out of the database
// backups. They are read at each use, so a change applies at once.

// Turns a recording into text, or throws a DocketError that says why it could not. The vocabulary lists words to
// spell right: the names Docket knows that no dictionary does.
export type Transcriber = (audio: File, vocabulary: string[]) => Promise<string>;

// Fast, cheap and good at French.
export const DEFAULT_VOICE_MODEL: VoiceModel = 'voxtral-mini-transcribe-3';

const KEYS: Record<VoiceProvider, string> = { mistral: 'MISTRAL_API_KEY', openai: 'OPENAI_API_KEY' };
const MODEL = 'TRANSCRIBE_MODEL';
// Where the model was kept while only Mistral transcribed: still read, and dropped once a model is chosen again.
const MISTRAL_MODEL = 'MISTRAL_TRANSCRIBE_MODEL';
// The owner's keywords, on one line: `TRANSCRIBE_KEYWORDS=Docket, Voxtral, Claude Code`.
const KEYWORDS = 'TRANSCRIBE_KEYWORDS';
const KEYWORD_SEPARATORS = /[,;\r\n]/;
const HINT_LENGTH = 4;

export function voiceSettings(home: string): VoiceSettings {
  return {
    model: voiceModel(home),
    keyHints: { mistral: keyHint(home, 'mistral'), openai: keyHint(home, 'openai') },
    keywords: voiceKeywords(home),
  };
}

export function updateVoiceSettings(home: string, patch: VoicePatch): VoiceSettings {
  for (const provider of VOICE_PROVIDERS) {
    const apiKey = patch.apiKeys?.[provider];
    if (apiKey === undefined) continue;
    setEnvFileValue(envFile(home), KEYS[provider], apiKey === null ? null : checkedKey(apiKey, provider));
  }
  if (patch.model !== undefined) {
    setEnvFileValue(envFile(home), MODEL, patch.model);
    setEnvFileValue(envFile(home), MISTRAL_MODEL, null);
  }
  if (patch.keywords !== undefined) {
    const keywords = keywordList(patch.keywords);
    setEnvFileValue(envFile(home), KEYWORDS, keywords.length ? keywords.join(', ') : null);
  }
  return voiceSettings(home);
}

export function voiceApiKey(home: string, provider: VoiceProvider): string | null {
  return envFileValue(envFile(home), KEYS[provider]);
}

// The model chosen, else the default, also when the one written by hand is unknown.
export function voiceModel(home: string): VoiceModel {
  const written = envFileValue(envFile(home), MODEL) ?? envFileValue(envFile(home), MISTRAL_MODEL);
  return VOICE_MODELS.find((model) => model === written) ?? DEFAULT_VOICE_MODEL;
}

// The terms the owner wants spelled right, in the order they were added.
export function voiceKeywords(home: string): string[] {
  return keywordList([envFileValue(envFile(home), KEYWORDS) ?? '']);
}

function keyHint(home: string, provider: VoiceProvider): string | null {
  return voiceApiKey(home, provider)?.slice(-HINT_LENGTH) ?? null;
}

// The key goes in the .env file as it is: one word, nothing a quote or a comment could break.
function checkedKey(key: string, provider: VoiceProvider): string {
  const trimmed = key.trim();
  if (!/^[\w.-]+$/.test(trimmed)) {
    throw new DocketError('invalid', `This does not look like an API key from ${VOICE_PROVIDER_NAMES[provider]}`);
  }
  return trimmed;
}

// Every term once whatever its case, trimmed, split where a comma, a semicolon or a line break separates two: a
// pasted list becomes a term each, and none holds the separator of the .env line.
function keywordList(texts: string[]): string[] {
  const terms = texts.flatMap((text) => text.split(KEYWORD_SEPARATORS)).map((term) => term.replace(/\s+/g, ' ').trim());
  const seen = new Set<string>();
  return terms.filter((term) => {
    const key = term.toLowerCase();
    if (!term || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function envFile(home: string): string {
  return join(home, '.env');
}
