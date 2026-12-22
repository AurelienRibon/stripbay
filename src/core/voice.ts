import { join } from 'node:path';
import { apiKeyHint, checkedApiKey, envFileEntry, envFileValue, setEnvFileValue } from './config';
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
// keys, the model and the owner's keywords live in <home>/.env, with the other settings and out of the database
// backups. They are read at each use, so a change applies at once.

// Turns a recording into text, or throws a StripbayError that says why it could not. The vocabulary lists words to
// spell right: the names Stripbay knows that no dictionary does.
export type Transcriber = (audio: File, vocabulary: string[]) => Promise<string>;

// Fast, cheap and good at French.
export const DEFAULT_VOICE_MODEL: VoiceModel = 'voxtral-mini';

const KEYS: Record<VoiceProvider, string> = { mistral: 'MISTRAL_API_KEY', openai: 'OPENAI_API_KEY' };
const MODEL = 'TRANSCRIBE_MODEL';
// Where the model was kept while only Mistral transcribed: still read, and dropped once a model is chosen again.
const MISTRAL_MODEL = 'MISTRAL_TRANSCRIBE_MODEL';
// The owner's keywords, on one line: `TRANSCRIBE_KEYWORDS=Stripbay, Voxtral, Claude Code`.
const KEYWORDS = 'TRANSCRIBE_KEYWORDS';
// The keywords of a fresh install, until the owner edits the list: emptied, it is written empty and stays so.
const DEFAULT_KEYWORDS = ['Stripbay'];
const KEYWORD_SEPARATORS = /[,;\r\n]/;

export function voiceSettings(home: string): VoiceSettings {
  return {
    model: voiceModel(home),
    keyHints: { mistral: apiKeyHint(voiceApiKey(home, 'mistral')), openai: apiKeyHint(voiceApiKey(home, 'openai')) },
    keywords: voiceKeywords(home),
  };
}

export function updateVoiceSettings(home: string, patch: VoicePatch): VoiceSettings {
  for (const provider of VOICE_PROVIDERS) {
    const apiKey = patch.apiKeys?.[provider];
    if (apiKey === undefined) continue;
    setEnvFileValue(
      envFile(home),
      KEYS[provider],
      apiKey === null ? null : checkedApiKey(apiKey, VOICE_PROVIDER_NAMES[provider]),
    );
  }
  if (patch.model !== undefined) {
    setEnvFileValue(envFile(home), MODEL, patch.model);
    setEnvFileValue(envFile(home), MISTRAL_MODEL, null);
  }
  if (patch.keywords !== undefined) {
    const keywords = keywordList(patch.keywords);
    setEnvFileValue(envFile(home), KEYWORDS, keywords.join(', '));
  }
  return voiceSettings(home);
}

export function voiceApiKey(home: string, provider: VoiceProvider): string | null {
  return envFileValue(envFile(home), KEYS[provider]);
}

// The model chosen, also when written with a version ("voxtral-small-transcribe-3"), else the default.
export function voiceModel(home: string): VoiceModel {
  const written = envFileValue(envFile(home), MODEL) ?? envFileValue(envFile(home), MISTRAL_MODEL);
  return VOICE_MODELS.find((model) => written?.startsWith(model)) ?? DEFAULT_VOICE_MODEL;
}

// The terms the owner wants spelled right, in the order they were added.
export function voiceKeywords(home: string): string[] {
  const written = envFileEntry(envFile(home), KEYWORDS);
  return written === null ? [...DEFAULT_KEYWORDS] : keywordList([written]);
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
