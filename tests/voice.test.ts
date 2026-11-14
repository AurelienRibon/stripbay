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
  test('start without a key, on the most accurate model', () => {
    expect(voiceSettings(tempDir())).toEqual({ model: 'voxtral-small-transcribe-latest', keyHint: null });
  });

  test('keep the key in <home>/.env and only show its end', () => {
    const home = tempDir();
    const saved = updateVoiceSettings(home, { apiKey: ' abcd1234WXYZ ', model: 'voxtral-mini-transcribe-latest' });
    expect(saved).toEqual({ model: 'voxtral-mini-transcribe-latest', keyHint: 'WXYZ' });
    expect(readFileSync(join(home, '.env'), 'utf8')).toContain('MISTRAL_API_KEY=abcd1234WXYZ\n');
    expect(updateVoiceSettings(home, { apiKey: null })).toEqual({ ...saved, keyHint: null });
  });

  test('refuse a key the .env file could not hold, and ignore an unknown model written by hand', () => {
    const home = tempDir();
    expect(() => updateVoiceSettings(home, { apiKey: 'two words' })).toThrow('does not look like a Mistral API key');
    expect(() => updateVoiceSettings(home, { apiKey: '' })).toThrow('does not look like a Mistral API key');
    writeFileSync(join(home, '.env'), 'MISTRAL_TRANSCRIBE_MODEL=whisper\n');
    expect(voiceSettings(home).model).toBe('voxtral-small-transcribe-latest');
  });
});

describe('Mistral transcriber', () => {
  const received: { auth: string | null; model: unknown; file: unknown }[] = [];
  let mistral: ReturnType<typeof Bun.serve>;
  let home: string;

  // Mistral as the tests need it: the text of a recording named after it, or the refusal it names.
  beforeAll(() => {
    mistral = Bun.serve({
      port: 0,
      async fetch(req) {
        const form = await req.formData();
        const file = form.get('file');
        received.push({ auth: req.headers.get('authorization'), model: form.get('model'), file });
        const name = file instanceof File ? file.name : '';
        if (name === 'refused.wav') return Response.json({ message: 'Unauthorized' }, { status: 401 });
        if (name === 'invalid.wav')
          return Response.json({ detail: 'Audio file could not be decoded' }, { status: 422 });
        return Response.json({ model: form.get('model'), text: ' Bonjour Docket. ', language: 'fr', segments: [] });
      },
    });
    home = tempDir();
    updateVoiceSettings(home, { apiKey: 'mistral-key' });
  });

  afterAll(() => mistral.stop());

  const transcribe = (name: string) => mistralTranscriber(home, mistral.url.origin)(recording(name));

  test('sends the recording to the chosen model with the key, and gives back its text', async () => {
    expect(await transcribe('dictation.wav')).toBe('Bonjour Docket.');
    const last = received.at(-1);
    expect(last).toMatchObject({ auth: 'Bearer mistral-key', model: 'voxtral-small-transcribe-latest' });
    expect(last?.file instanceof File && (await last.file.text())).toBe('RIFF');
  });

  test("says why Mistral turned the recording down, in Mistral's words", async () => {
    await expect(transcribe('refused.wav')).rejects.toThrow('Mistral refused the API key: check it in Settings');
    await expect(transcribe('invalid.wav')).rejects.toThrow('Mistral could not transcribe (422): Audio file could not');
  });

  test('asks for a key before calling Mistral', async () => {
    const calls = received.length;
    await expect(mistralTranscriber(tempDir(), mistral.url.origin)(recording('x.wav'))).rejects.toThrow(
      'Add a Mistral API key in Settings',
    );
    expect(received.length).toBe(calls);
  });
});

describe('voice routes', () => {
  const heard: string[] = [];
  const transcriber: Transcriber = async (audio) => {
    heard.push(audio.name);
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
    const patch = { apiKey: 'sk-secret-9876', model: 'voxtral-mini-transcribe-latest' };
    const saved = await call<VoiceSettings>('PATCH', '/api/settings/voice', JSON.stringify(patch));
    expect(saved).toEqual({ model: 'voxtral-mini-transcribe-latest', keyHint: '9876' });
    const read = await fetch(`${base}/api/settings/voice`).then((response) => response.text());
    expect(JSON.parse(read)).toEqual(saved);
    expect(read).not.toContain('secret');
  });

  test('refuse a model Docket does not offer', async () => {
    const response = await fetch(`${base}/api/settings/voice`, { method: 'PATCH', body: '{"model":"whisper-1"}' });
    expect(response.status).toBe(400);
  });

  test('turn a recording into text', async () => {
    const form = new FormData();
    form.set('audio', recording('dictation.wav'));
    expect(await call<{ text: string }>('POST', '/api/transcriptions', form)).toEqual({ text: 'Ajoute un bouton' });
    expect(heard).toEqual(['dictation.wav']);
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
  return new File(['RIFF'], name, { type: 'audio/wav' });
}
