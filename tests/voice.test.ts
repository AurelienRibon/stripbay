import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setEnvFileValue } from '../src/core/config';
import type { VoiceSettings } from '../src/core/types';
import { updateVoiceSettings, voiceSettings, type Transcriber } from '../src/core/voice';
import { mistralTranscriber } from '../src/llm/transcriber';
import { startServer, type RunningServer } from '../src/server/main';
import { tempDir, testStore } from './helpers';

describe('.env file writes', () => {
  test('a value replaces its line, null removes it, the other lines stay', () => {
    const path = join(tempDir(), '.env');
    writeFileSync(path, '# keys\nANTHROPIC_API_KEY=sk-ant\nexport MISTRAL_API_KEY="old"\n\n');
    setEnvFileValue(path, 'MISTRAL_API_KEY', 'new');
    expect(readFileSync(path, 'utf8')).toBe('# keys\nANTHROPIC_API_KEY=sk-ant\nMISTRAL_API_KEY=new\n');
    setEnvFileValue(path, 'MISTRAL_API_KEY', null);
    expect(readFileSync(path, 'utf8')).toBe('# keys\nANTHROPIC_API_KEY=sk-ant\n');
  });

  test('a new file is readable by its owner only', () => {
    const path = join(tempDir(), '.env');
    setEnvFileValue(path, 'MISTRAL_API_KEY', 'abc');
    expect(readFileSync(path, 'utf8')).toBe('MISTRAL_API_KEY=abc\n');
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });
});

describe('voice settings', () => {
  test('start without a key, on the light model', () => {
    expect(voiceSettings(tempDir())).toEqual({ model: 'voxtral-mini-transcribe-3', keyHint: null });
  });

  test('keep the key in <home>/.env and only show its end', () => {
    const home = tempDir();
    const saved = updateVoiceSettings(home, { apiKey: ' abcd1234WXYZ ', model: 'voxtral-small-transcribe-3' });
    expect(saved).toEqual({ model: 'voxtral-small-transcribe-3', keyHint: 'WXYZ' });
    expect(readFileSync(join(home, '.env'), 'utf8')).toContain('MISTRAL_API_KEY=abcd1234WXYZ\n');
    expect(updateVoiceSettings(home, { apiKey: null })).toEqual({ ...saved, keyHint: null });
  });

  test('refuse a key the .env file could not hold, and ignore an unknown model written by hand', () => {
    const home = tempDir();
    expect(() => updateVoiceSettings(home, { apiKey: 'two words' })).toThrow('does not look like a Mistral API key');
    expect(() => updateVoiceSettings(home, { apiKey: '' })).toThrow('does not look like a Mistral API key');
    writeFileSync(join(home, '.env'), 'MISTRAL_TRANSCRIBE_MODEL=whisper\n');
    expect(voiceSettings(home).model).toBe('voxtral-mini-transcribe-3');
  });
});

describe('Mistral transcriber', () => {
  const received: { auth: string | null; model: unknown; file: unknown; terms: unknown[] }[] = [];
  let mistral: ReturnType<typeof Bun.serve>;
  let home: string;

  // Mistral as the tests need it: the text of a recording named after it, or the refusal it names.
  beforeAll(() => {
    mistral = Bun.serve({
      port: 0,
      async fetch(req) {
        const form = await req.formData();
        const file = form.get('file');
        const terms = form.getAll('context_bias');
        received.push({ auth: req.headers.get('authorization'), model: form.get('model'), file, terms });
        const name = file instanceof File ? file.name : '';
        if (name === 'refused.webm') return Response.json({ message: 'Unauthorized' }, { status: 401 });
        if (name === 'invalid.webm')
          return Response.json({ detail: 'Audio file could not be decoded' }, { status: 422 });
        return Response.json({ model: form.get('model'), text: ' Bonjour Docket. ', language: 'fr', segments: [] });
      },
    });
    home = tempDir();
    updateVoiceSettings(home, { apiKey: 'mistral-key' });
  });

  afterAll(() => mistral.stop());

  const transcribe = (name: string, vocabulary: string[] = []) =>
    mistralTranscriber(home, mistral.url.origin)(recording(name), vocabulary);

  test('sends the recording as it is to the chosen model with the key, and gives back its text', async () => {
    expect(await transcribe('dictation.webm', ['STOIC', 'Cardslot'])).toBe('Bonjour Docket.');
    const last = received.at(-1);
    expect(last).toMatchObject({ auth: 'Bearer mistral-key', model: 'voxtral-mini-transcribe-3' });
    expect(last?.terms).toEqual(['STOIC', 'Cardslot']);
    expect(last?.file instanceof File && [last.file.name, await last.file.text()]).toEqual(['dictation.webm', 'OPUS']);
  });

  test('sends a hundred words of vocabulary at most, what Mistral takes', async () => {
    await transcribe(
      'dictation.webm',
      Array.from({ length: 120 }, (_, index) => `word${index}`),
    );
    expect(received.at(-1)?.terms).toHaveLength(100);
  });

  test("says why Mistral turned the recording down, in Mistral's words", async () => {
    await expect(transcribe('refused.webm')).rejects.toThrow('Mistral refused the API key: check it in Settings');
    await expect(transcribe('invalid.webm')).rejects.toThrow(
      'Mistral could not transcribe (422): Audio file could not',
    );
  });

  test('asks for a key before calling Mistral', async () => {
    const calls = received.length;
    await expect(mistralTranscriber(tempDir(), mistral.url.origin)(recording('x.webm'), [])).rejects.toThrow(
      'Add a Mistral API key in Settings',
    );
    expect(received.length).toBe(calls);
  });
});

describe('voice routes', () => {
  const heard: { name: string; vocabulary: string[] }[] = [];
  const transcriber: Transcriber = async (audio, vocabulary) => {
    heard.push({ name: audio.name, vocabulary });
    return 'Ajoute un bouton';
  };
  let server: RunningServer;
  let base: string;

  beforeAll(() => {
    server = startServer({ store: testStore(), port: 0, webDist: tempDir(), transcriber });
    base = `http://127.0.0.1:${server.port}`;
  });

  afterAll(() => server.stop());

  test('save the settings and never send the key back', async () => {
    const patch = { apiKey: 'sk-secret-9876', model: 'voxtral-small-transcribe-3' };
    const saved = await call<VoiceSettings>('PATCH', '/api/settings/voice', JSON.stringify(patch));
    expect(saved).toEqual({ model: 'voxtral-small-transcribe-3', keyHint: '9876' });
    const read = await fetch(`${base}/api/settings/voice`).then((response) => response.text());
    expect(JSON.parse(read)).toEqual(saved);
    expect(read).not.toContain('secret');
  });

  test('refuse a model Docket does not offer', async () => {
    const response = await fetch(`${base}/api/settings/voice`, { method: 'PATCH', body: '{"model":"whisper-1"}' });
    expect(response.status).toBe(400);
  });

  test('turn a recording into text, with the names of the apps and their tags as vocabulary', async () => {
    const form = new FormData();
    form.set('audio', recording('dictation.webm'));
    expect(await call<{ text: string }>('POST', '/api/transcriptions', form)).toEqual({ text: 'Ajoute un bouton' });
    expect(heard).toEqual([{ name: 'dictation.webm', vocabulary: ['STOIC', 'ui', 'charts'] }]);
    const empty = await fetch(`${base}/api/transcriptions`, { method: 'POST', body: new FormData() });
    expect(empty.status).toBe(400);
  });

  async function call<T>(method: string, path: string, body: string | FormData): Promise<T> {
    const response = await fetch(`${base}${path}`, { method, body });
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    return response.json() as Promise<T>;
  }
});

function recording(name: string): File {
  return new File(['OPUS'], name, { type: 'audio/webm' });
}
