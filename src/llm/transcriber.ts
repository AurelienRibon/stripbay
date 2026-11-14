import { DocketError } from '../core/errors';
import { isRecord } from '../core/validate';
import { mistralApiKey, voiceModel, type Transcriber } from '../core/voice';

const MISTRAL_URL = 'https://api.mistral.ai';
const TIMEOUT_MS = 60_000;
const MAX_VOCABULARY = 100; // what Mistral documents

// Writes recordings down with Mistral's Voxtral, on the key and the model of the Settings page, read at each call.
// Voxtral reads the stream whatever its container (WebM, MP4, AAC), as long as the file name does not contradict it.
export function mistralTranscriber(home: string, baseUrl = MISTRAL_URL): Transcriber {
  return async (audio, vocabulary) => {
    const apiKey = mistralApiKey(home);
    if (!apiKey) throw new DocketError('invalid', 'Add a Mistral API key in Settings to dictate');
    const form = new FormData();
    form.set('model', voiceModel(home));
    form.set('file', audio);
    for (const term of vocabulary.slice(0, MAX_VOCABULARY)) form.append('context_bias', term);
    const response = await post(`${baseUrl}/v1/audio/transcriptions`, apiKey, form);
    if (!response.ok) throw new DocketError('failed', await refusal(response));
    const data: unknown = await response.json();
    if (!isRecord(data) || typeof data.text !== 'string') throw new DocketError('failed', 'Mistral sent no text back');
    return data.text.trim();
  };
}

async function post(url: string, apiKey: string, form: FormData): Promise<Response> {
  try {
    const headers = { Authorization: `Bearer ${apiKey}` };
    return await fetch(url, { method: 'POST', headers, body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new DocketError('failed', 'Mistral did not answer in time');
    }
    throw new DocketError('failed', `Mistral is not reachable: ${error instanceof Error ? error.message : error}`);
  }
}

// What to tell the owner about a request Mistral turned down: its own words when it gives some.
async function refusal(response: Response): Promise<string> {
  if (response.status === 401) return 'Mistral refused the API key: check it in Settings';
  const detail = mistralMessage(await response.text());
  return `Mistral could not transcribe (${response.status})${detail ? `: ${detail}` : ''}`;
}

// Mistral errors carry `message`, its request checks a `detail` string or list.
function mistralMessage(body: string): string {
  try {
    const data: unknown = JSON.parse(body);
    const said = isRecord(data) ? (data.message ?? data.detail) : undefined;
    if (said === undefined) return '';
    return (typeof said === 'string' ? said : JSON.stringify(said)).slice(0, 300);
  } catch {
    return body.slice(0, 300);
  }
}
