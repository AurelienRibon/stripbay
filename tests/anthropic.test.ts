import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { anthropicApiKey, anthropicSettings, updateAnthropicSettings } from '../src/core/anthropic';
import { startServer } from '../src/server/main';
import { tempDir, testStore } from './helpers';

describe('anthropic settings', () => {
  const exported = process.env.ANTHROPIC_API_KEY;
  afterEach(() => {
    if (exported === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = exported;
  });

  test('keep the Anthropic key in <home>/.env and only show its end', () => {
    const home = tempDir();
    writeFileSync(join(home, '.env'), 'MISTRAL_API_KEY=abc\n');
    expect(anthropicSettings(home)).toEqual({ anthropicKeyHint: null });
    expect(updateAnthropicSettings(home, { anthropicApiKey: ' sk-ant-api03-a_b-9876 ' })).toEqual({
      anthropicKeyHint: '9876',
    });
    expect(readFileSync(join(home, '.env'), 'utf8')).toBe(
      'MISTRAL_API_KEY=abc\nANTHROPIC_API_KEY=sk-ant-api03-a_b-9876\n',
    );
    expect(anthropicApiKey(home)).toBe('sk-ant-api03-a_b-9876');
    expect(updateAnthropicSettings(home, { anthropicApiKey: null })).toEqual({ anthropicKeyHint: null });
    expect(readFileSync(join(home, '.env'), 'utf8')).toBe('MISTRAL_API_KEY=abc\n');
  });

  test('refuse a key the .env file could not hold', () => {
    expect(() => updateAnthropicSettings(tempDir(), { anthropicApiKey: 'two words' })).toThrow(
      'does not look like an API key from Anthropic',
    );
  });

  test('ignore an exported ANTHROPIC_API_KEY, which Claude Code would pick up too', () => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-exported';
    expect(anthropicApiKey(tempDir())).toBeNull();
  });

  test('through the server', async () => {
    const server = startServer({ store: testStore(), port: 0 });
    try {
      expect(await (await fetch(`${server.url}/api/settings/anthropic`)).json()).toEqual({ anthropicKeyHint: null });
      expect((await patch(server.url, {})).status).toBe(400);
      expect(await (await patch(server.url, { anthropicApiKey: 'sk-ant-1234' })).json()).toEqual({
        anthropicKeyHint: '1234',
      });
      expect(await (await patch(server.url, { anthropicApiKey: null })).json()).toEqual({ anthropicKeyHint: null });
    } finally {
      await server.stop();
    }
  });
});

function patch(url: string, body: object): Promise<Response> {
  return fetch(`${url}/api/settings/anthropic`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
