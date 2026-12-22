import { StripbayError } from '../core/errors';
import { VOICE_MODEL_PROVIDERS, VOICE_PROVIDER_NAMES, type VoiceModel, type VoiceProvider } from '../core/types';
import { isRecord } from '../core/validate';
import { voiceApiKey, voiceModel, type Transcriber } from '../core/voice';

const BASE_URLS: Record<VoiceProvider, string> = {
  mistral: 'https://api.mistral.ai',
  openai: 'https://api.openai.com',
};
// The version of each model that runs, by its API id: the only place to change for a new one. Mistral has no id that
// follows its latest version, its `-latest` ones stay generations behind.
const API_IDS: Record<VoiceModel, string> = {
  'voxtral-mini': 'voxtral-mini-transcribe-3-1',
  'voxtral-small': 'voxtral-small-transcribe-3-1',
  'gpt-transcribe': 'gpt-transcribe',
};
const TIMEOUT_MS = 60_000;
const MAX_MISTRAL_TERMS = 100; // what Mistral documents

// Writes recordings down with the model of the Settings page and its provider's key, both read at each call. Mistral
// copied OpenAI's route: only the vocabulary and the errors differ. Both read the stream whatever its container
// (WebM, MP4, AAC), as long as the file name does not contradict it.
export function voiceTranscriber(home: string, baseUrls = BASE_URLS): Transcriber {
  return async (audio, vocabulary) => {
    const model = voiceModel(home);
    const provider = VOICE_MODEL_PROVIDERS[model];
    const name = VOICE_PROVIDER_NAMES[provider];
    const apiKey = voiceApiKey(home, provider);
    if (!apiKey) throw new StripbayError('invalid', `Add your ${name} API key in Settings to dictate`);
    const form = new FormData();
    form.set('model', API_IDS[model]);
    form.set('file', audio);
    appendVocabulary(form, provider, vocabulary);
    const response = await post(`${baseUrls[provider]}/v1/audio/transcriptions`, apiKey, form, name);
    if (!response.ok) throw new StripbayError('failed', await refusal(response, name));
    const data: unknown = await response.json();
    if (!isRecord(data) || typeof data.text !== 'string')
      throw new StripbayError('failed', `${name} sent no text back`);
    return data.text.trim();
  };
}

// Mistral takes the terms as `context_bias`, a hundred at most. OpenAI takes them as `keywords`, and turns the whole
// request down for one term with an angle bracket or a line break.
function appendVocabulary(form: FormData, provider: VoiceProvider, terms: string[]): void {
  if (provider === 'mistral') {
    for (const term of terms.slice(0, MAX_MISTRAL_TERMS)) form.append('context_bias', term);
  } else {
    for (const term of terms.filter((term) => !/[<>\r\n]/.test(term))) form.append('keywords[]', term);
  }
}

async function post(url: string, apiKey: string, form: FormData, name: string): Promise<Response> {
  try {
    const headers = { Authorization: `Bearer ${apiKey}` };
    return await fetch(url, { method: 'POST', headers, body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new StripbayError('failed', `${name} did not answer in time`);
    }
    throw new StripbayError('failed', `${name} is not reachable: ${error instanceof Error ? error.message : error}`);
  }
}

// What to tell the owner about a request the provider turned down: its own words when it gives some.
async function refusal(response: Response, name: string): Promise<string> {
  if (response.status === 401) return `${name} refused the API key: check it in Settings`;
  const detail = providerMessage(await response.text());
  return `${name} could not transcribe (${response.status})${detail ? `: ${detail}` : ''}`;
}

// OpenAI errors carry `error.message`. Mistral's carry `message`, its request checks a `detail` string or list.
function providerMessage(body: string): string {
  try {
    const data: unknown = JSON.parse(body);
    if (!isRecord(data)) return '';
    const said = isRecord(data.error) ? data.error.message : (data.message ?? data.detail);
    if (said === undefined) return '';
    return (typeof said === 'string' ? said : JSON.stringify(said)).slice(0, 300);
  } catch {
    return body.slice(0, 300);
  }
}
