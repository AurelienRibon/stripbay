import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setEnvFileValue } from '../src/core/config';
import type { VoiceModel, VoiceProvider, VoiceSettings } from '../src/core/types';
import { updateVoiceSettings, voiceSettings, type Transcriber } from '../src/core/voice';
import { voiceTranscriber } from '../src/llm/transcriber';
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
  test('start without keys, on the light model, with Stripbay as the only keyword', () => {
    expect(voiceSettings(tempDir())).toEqual({
      model: 'voxtral-mini',
      keyHints: { mistral: null, openai: null },
      keywords: ['Stripbay'],
    });
  });

  test('keep one key per provider in <home>/.env and only show their end', () => {
    const home = tempDir();
    const saved = updateVoiceSettings(home, {
      apiKeys: { mistral: ' abcd1234WXYZ ', openai: 'sk-proj-a_b.c-9876' },
      model: 'gpt-transcribe',
    });
    expect(saved).toEqual({
      model: 'gpt-transcribe',
      keyHints: { mistral: 'WXYZ', openai: '9876' },
      keywords: ['Stripbay'],
    });
    const env = readFileSync(join(home, '.env'), 'utf8');
    expect(env).toContain('MISTRAL_API_KEY=abcd1234WXYZ\n');
    expect(env).toContain('OPENAI_API_KEY=sk-proj-a_b.c-9876\n');
    expect(updateVoiceSettings(home, { apiKeys: { openai: null } }).keyHints).toEqual({
      mistral: 'WXYZ',
      openai: null,
    });
  });

  test('refuse a key the .env file could not hold, and ignore an unknown model written by hand', () => {
    const home = tempDir();
    expect(() => updateVoiceSettings(home, { apiKeys: { mistral: 'two words' } })).toThrow(
      'does not look like an API key from Mistral',
    );
    expect(() => updateVoiceSettings(home, { apiKeys: { openai: '' } })).toThrow(
      'does not look like an API key from OpenAI',
    );
    writeFileSync(join(home, '.env'), 'TRANSCRIBE_MODEL=whisper\n');
    expect(voiceSettings(home).model).toBe('voxtral-mini');
  });

  test('run the version of today for a model kept with the one of its time', () => {
    const home = tempDir();
    writeFileSync(join(home, '.env'), 'TRANSCRIBE_MODEL=voxtral-small-transcribe-3\n');
    expect(voiceSettings(home).model).toBe('voxtral-small');
  });

  test('keep the keywords on one line, each once, a pasted list split into terms', () => {
    const home = tempDir();
    const saved = updateVoiceSettings(home, {
      keywords: ['Stripbay', '  Claude   Code ', 'voxtral; Deckbook,\nSTORM', 'stripbay', ''],
    });
    expect(saved.keywords).toEqual(['Stripbay', 'Claude Code', 'voxtral', 'Deckbook', 'STORM']);
    expect(readFileSync(join(home, '.env'), 'utf8')).toBe(
      'TRANSCRIBE_KEYWORDS=Stripbay, Claude Code, voxtral, Deckbook, STORM\n',
    );
    expect(updateVoiceSettings(home, { model: 'gpt-transcribe' }).keywords).toHaveLength(5);
  });

  test('keep the default keyword removed once the owner removes it', () => {
    const home = tempDir();
    expect(updateVoiceSettings(home, { keywords: [] }).keywords).toEqual([]);
    expect(readFileSync(join(home, '.env'), 'utf8')).toBe('TRANSCRIBE_KEYWORDS=\n');
    expect(updateVoiceSettings(home, { model: 'gpt-transcribe' }).keywords).toEqual([]);
  });

  test('read the model where only Mistral kept it, until another one is chosen', () => {
    const home = tempDir();
    writeFileSync(join(home, '.env'), 'MISTRAL_API_KEY=abc\nMISTRAL_TRANSCRIBE_MODEL=voxtral-small-transcribe-3\n');
    expect(voiceSettings(home).model).toBe('voxtral-small');
    updateVoiceSettings(home, { model: 'gpt-transcribe' });
    expect(readFileSync(join(home, '.env'), 'utf8')).toBe('MISTRAL_API_KEY=abc\nTRANSCRIBE_MODEL=gpt-transcribe\n');
  });
});

describe('voice transcriber', () => {
  interface Received {
    provider: VoiceProvider;
    auth: string | null;
    model: unknown;
    file: unknown;
    contextBias: unknown[];
    keywords: unknown[];
  }
  const received: Received[] = [];
  let api: ReturnType<typeof Bun.serve>;
  let urls: Record<VoiceProvider, string>;
  let home: string;

  // Mistral and OpenAI as the tests need them, OpenAI under /openai: the text of a recording named after it, or the
  // refusal it names, in the words of each.
  beforeAll(() => {
    api = Bun.serve({
      port: 0,
      async fetch(req) {
        const provider = new URL(req.url).pathname.startsWith('/openai/') ? 'openai' : 'mistral';
        const form = await req.formData();
        const file = form.get('file');
        received.push({
          provider,
          auth: req.headers.get('authorization'),
          model: form.get('model'),
          file,
          contextBias: form.getAll('context_bias'),
          keywords: form.getAll('keywords[]'),
        });
        const name = file instanceof File ? file.name : '';
        if (name === 'refused.webm') return Response.json({ message: 'Unauthorized' }, { status: 401 });
        if (name === 'invalid.webm')
          return Response.json(refusal(provider, 'Audio file is corrupted'), { status: 400 });
        return Response.json({ text: ' Bonjour Stripbay. ' });
      },
    });
    urls = { mistral: api.url.origin, openai: `${api.url.origin}/openai` };
    home = tempDir();
    updateVoiceSettings(home, { apiKeys: { mistral: 'mistral-key', openai: 'openai-key' } });
  });

  afterAll(() => api.stop());

  const transcribe = (model: VoiceModel, name: string, vocabulary: string[] = []) => {
    updateVoiceSettings(home, { model });
    return voiceTranscriber(home, urls)(recording(name), vocabulary);
  };

  test('sends the recording as it is to Mistral with its key, the vocabulary as context bias', async () => {
    expect(await transcribe('voxtral-mini', 'dictation.webm', ['STORM', 'Deckbook'])).toBe('Bonjour Stripbay.');
    const last = received.at(-1);
    expect(last).toMatchObject({
      provider: 'mistral',
      auth: 'Bearer mistral-key',
      model: 'voxtral-mini-transcribe-3-1',
    });
    expect(last).toMatchObject({ contextBias: ['STORM', 'Deckbook'], keywords: [] });
    expect(last?.file instanceof File && [last.file.name, await last.file.text()]).toEqual(['dictation.webm', 'OPUS']);
  });

  test('sends a hundred words of vocabulary to Mistral at most, what it takes', async () => {
    const vocabulary = Array.from({ length: 120 }, (_, index) => `word${index}`);
    await transcribe('voxtral-small', 'dictation.webm', vocabulary);
    expect(received.at(-1)?.contextBias).toHaveLength(100);
    expect(received.at(-1)?.model).toBe('voxtral-small-transcribe-3-1');
  });

  test('sends GPT Transcribe to OpenAI with its key, the vocabulary as keywords it accepts', async () => {
    expect(await transcribe('gpt-transcribe', 'dictation.webm', ['STORM', 'a<b', 'two\nlines', 'Deckbook'])).toBe(
      'Bonjour Stripbay.',
    );
    const last = received.at(-1);
    expect(last).toMatchObject({ provider: 'openai', auth: 'Bearer openai-key', model: 'gpt-transcribe' });
    expect(last).toMatchObject({ keywords: ['STORM', 'Deckbook'], contextBias: [] });
  });

  test("says why a provider turned the recording down, in the provider's words", async () => {
    await expect(transcribe('voxtral-mini', 'refused.webm')).rejects.toThrow(
      'Mistral refused the API key: check it in Settings',
    );
    await expect(transcribe('voxtral-mini', 'invalid.webm')).rejects.toThrow(
      'Mistral could not transcribe (400): Audio file is corrupted',
    );
    await expect(transcribe('gpt-transcribe', 'refused.webm')).rejects.toThrow(
      'OpenAI refused the API key: check it in Settings',
    );
    await expect(transcribe('gpt-transcribe', 'invalid.webm')).rejects.toThrow(
      'OpenAI could not transcribe (400): Audio file is corrupted',
    );
  });

  test("asks for the key of the chosen model's provider before calling it", async () => {
    const calls = received.length;
    const mistralOnly = tempDir();
    updateVoiceSettings(mistralOnly, { apiKeys: { mistral: 'mistral-key' }, model: 'gpt-transcribe' });
    await expect(voiceTranscriber(mistralOnly, urls)(recording('x.webm'), [])).rejects.toThrow(
      'Add your OpenAI API key in Settings',
    );
    await expect(voiceTranscriber(tempDir(), urls)(recording('x.webm'), [])).rejects.toThrow(
      'Add your Mistral API key in Settings',
    );
    expect(received.length).toBe(calls);
  });
});

// Mistral checks a request into a `detail`, OpenAI says it in `error.message`.
function refusal(provider: VoiceProvider, message: string): object {
  return provider === 'openai' ? { error: { message, type: 'invalid_request_error' } } : { detail: message };
}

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

  test('save the settings and never send the keys back', async () => {
    const patch = { apiKeys: { mistral: 'sk-secret-9876', openai: 'sk-proj-secret-5432' }, model: 'gpt-transcribe' };
    const saved = await call<VoiceSettings>('PATCH', '/api/settings/voice', JSON.stringify(patch));
    expect(saved).toEqual({
      model: 'gpt-transcribe',
      keyHints: { mistral: '9876', openai: '5432' },
      keywords: ['Stripbay'],
    });
    const read = await fetch(`${base}/api/settings/voice`).then((response) => response.text());
    expect(JSON.parse(read)).toEqual(saved);
    expect(read).not.toContain('secret');
  });

  test('refuse a model or a provider Stripbay does not offer', async () => {
    const bodies = [
      '{"model":"whisper-1"}',
      '{"apiKeys":{"elevenlabs":"key"}}',
      '{"apiKeys":"key"}',
      '{"keywords":"a"}',
    ];
    for (const body of bodies) {
      const response = await fetch(`${base}/api/settings/voice`, { method: 'PATCH', body });
      expect(response.status).toBe(400);
    }
  });

  test('turn a recording into text, with the keywords then the names of the apps and their tags as vocabulary', async () => {
    const form = new FormData();
    form.set('audio', recording('dictation.webm'));
    expect(await call<{ text: string }>('POST', '/api/transcriptions', form)).toEqual({ text: 'Ajoute un bouton' });
    await call('PATCH', '/api/settings/voice', JSON.stringify({ keywords: ['Voxtral', 'ui'] }));
    await call('POST', '/api/transcriptions', form);
    expect(heard).toEqual([
      { name: 'dictation.webm', vocabulary: ['Stripbay', 'STORM', 'ui', 'charts'] },
      { name: 'dictation.webm', vocabulary: ['Voxtral', 'ui', 'STORM', 'charts'] },
    ]);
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
