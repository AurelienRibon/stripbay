import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { askClaude, type ClaudeQuestion } from '../src/claude/ask';
import { linkScript, tempDir } from './helpers';

const previous = { claude: process.env.STRIPBAY_CLAUDE, key: process.env.ANTHROPIC_API_KEY };
afterEach(() => {
  restore('STRIPBAY_CLAUDE', previous.claude);
  restore('ANTHROPIC_API_KEY', previous.key);
});

const Slug = z.object({ slug: z.string() });
const QUESTION: ClaudeQuestion<z.infer<typeof Slug>> = {
  model: 'claude-haiku-5-5',
  effort: 'low',
  system: 'Name the branch.',
  content: [
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0K' } },
    { type: 'text', text: 'Le graphique clignote' },
  ],
  answer: Slug,
  timeoutMs: 5000,
};

describe('asking Claude through Claude Code', () => {
  test('on the Claude login: a print session without tools, settings or API key, that is not kept', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-test';
    const dir = fakeClaude(`{"type":"system","subtype":"init"}\n${result({ slug: 'chart-flicker' })}`);
    expect(await askClaude(QUESTION)).toEqual({ slug: 'chart-flicker' });
    const args = readFileSync(join(dir, 'args'), 'utf8').split('\n');
    expect(args.slice(0, 6)).toEqual([
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
    ]);
    expect(after(args, '--model')).toBe('claude-haiku-5-5');
    expect(after(args, '--effort')).toBe('low');
    expect(after(args, '--system-prompt')).toBe('Name the branch.');
    expect(JSON.parse(after(args, '--json-schema'))).toMatchObject({ properties: { slug: { type: 'string' } } });
    expect(after(args, '--tools')).toBe('');
    expect(args).toContain('--safe-mode');
    expect(args).toContain('--no-session-persistence');
    expect(readFileSync(join(dir, 'env'), 'utf8')).toStartWith('key=\n');
  });

  test('answers alone: no advisor model, and the messages of the other sessions are refused', async () => {
    const dir = fakeClaude(result({ slug: 'chart-flicker' }));
    await askClaude(QUESTION);
    const args = readFileSync(join(dir, 'args'), 'utf8').split('\n');
    expect(JSON.parse(after(args, '--settings'))).toEqual({ crossSessionInbound: 'refuse' });
    expect(readFileSync(join(dir, 'env'), 'utf8')).toContain('advisor=1\n');
  });

  test('sends the text and the images as one message on stream-json', async () => {
    const dir = fakeClaude(result({ slug: 'chart-flicker' }));
    await askClaude(QUESTION);
    expect(JSON.parse(readFileSync(join(dir, 'stdin'), 'utf8'))).toEqual({
      type: 'user',
      message: { role: 'user', content: QUESTION.content },
    });
  });

  test('has no answer when the model gave none', async () => {
    fakeClaude(JSON.stringify({ type: 'result', subtype: 'success', is_error: false }));
    expect(await askClaude(QUESTION)).toBeNull();
  });

  test("fails with Claude Code's own words", async () => {
    const failed = { type: 'result', subtype: 'error_during_execution', is_error: true, result: 'API Error: 529' };
    fakeClaude(JSON.stringify(failed));
    await expect(askClaude(QUESTION)).rejects.toThrow('Claude Code: API Error: 529');
    fakeClaude('Not logged in · Please run /login', 1);
    await expect(askClaude(QUESTION)).rejects.toThrow('Claude Code: Not logged in · Please run /login');
  });

  test('fails on an answer of another shape', async () => {
    fakeClaude(result({ name: 'chart-flicker' }));
    await expect(askClaude(QUESTION)).rejects.toThrow();
  });

  test('gives up once its time is over', async () => {
    fakeClaude('', 0, 5);
    await expect(askClaude({ ...QUESTION, timeoutMs: 200 })).rejects.toThrow('Claude Code gave no answer within 0.2 s');
  });
});

function result(answer: object): string {
  return JSON.stringify({ type: 'result', subtype: 'success', is_error: false, structured_output: answer });
}

function after(args: string[], option: string): string {
  return args[args.indexOf(option) + 1] ?? '';
}

function fakeClaude(output: string, code = 0, sleep = 0): string {
  const dir = tempDir();
  writeFileSync(join(dir, 'output'), output);
  writeFileSync(join(dir, 'code'), `${code}\n`);
  writeFileSync(join(dir, 'sleep'), `${sleep}\n`);
  linkScript(join(dir, 'claude'), CLAUDE);
  process.env.STRIPBAY_CLAUDE = join(dir, 'claude');
  return dir;
}

const CLAUDE = `#!/bin/sh
dir="\${0%/*}"
printf '%s\\n' "$@" > "$dir/args"
cat > "$dir/stdin"
echo "key=$ANTHROPIC_API_KEY" >> "$dir/env"
echo "advisor=$CLAUDE_CODE_DISABLE_ADVISOR_TOOL" >> "$dir/env"
read -r pause < "$dir/sleep"
if [ "$pause" != 0 ]; then exec sleep "$pause"; fi
read -r code < "$dir/code"
if [ "$code" = 0 ]; then cat "$dir/output"; else cat "$dir/output" >&2; fi
exit "$code"
`;

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
