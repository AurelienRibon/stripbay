import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RECOMMENDED_HELPERS } from '../src/core/helper-rules';
import { helperSetup, helperSetups, setHelperSetup } from '../src/core/helpers';
import { claudeBranchNamer } from '../src/llm/branch-namer';
import { startServer, type RunningServer } from '../src/server/main';
import { linkScript, tempDir, testStore } from './helpers';

const previous = process.env.STRIPBAY_CLAUDE;
afterEach(() => {
  if (previous === undefined) delete process.env.STRIPBAY_CLAUDE;
  else process.env.STRIPBAY_CLAUDE = previous;
});

describe('the model and the effort of a helper', () => {
  test('are the recommended ones until the owner sets others, each helper its own', () => {
    const home = tempDir();
    expect(helperSetups(home)).toEqual(RECOMMENDED_HELPERS);
    expect(helperSetup(home, 'conclusion')).toEqual({ model: 'opus', effort: 'medium' });

    const haiku = { model: 'haiku', effort: 'low' } as const;
    expect(setHelperSetup(home, 'conclusion', haiku)).toEqual({ ...RECOMMENDED_HELPERS, conclusion: haiku });
    expect(helperSetup(home, 'rewrite')).toEqual(RECOMMENDED_HELPERS.rewrite);
    expect(readFileSync(join(home, '.env'), 'utf8')).toBe(
      'HELPER_CONCLUSION_MODEL=haiku\nHELPER_CONCLUSION_EFFORT=low\n',
    );
  });

  test('fall back to the recommended ones when what is kept is no longer offered', () => {
    const home = tempDir();
    writeFileSync(join(home, '.env'), 'HELPER_REWRITE_MODEL=claude-gone-3\nHELPER_REWRITE_EFFORT=high\n');
    expect(helperSetup(home, 'rewrite')).toEqual({ model: 'sonnet', effort: 'high' });
  });

  test('run the latest version of a model kept as one version', () => {
    const home = tempDir();
    writeFileSync(join(home, '.env'), 'HELPER_REWRITE_MODEL=claude-opus-5-5\nHELPER_REWRITE_EFFORT=high\n');
    expect(helperSetup(home, 'rewrite')).toEqual({ model: 'opus', effort: 'high' });
  });

  test('are what the helper asks with, from its next question on', async () => {
    const home = tempDir();
    const dir = tempDir();
    linkScript(join(dir, 'claude'), CLAUDE);
    process.env.STRIPBAY_CLAUDE = join(dir, 'claude');
    const name = claudeBranchNamer(home);

    expect(await name({ title: 'Le graphique clignote', body: '' })).toBe('chart-flicker');
    expect(asked(dir)).toEqual({ model: 'haiku', effort: 'low' });
    setHelperSetup(home, 'branch', { model: 'sonnet', effort: 'medium' });
    await name({ title: 'Le graphique clignote', body: '' });
    expect(asked(dir)).toEqual({ model: 'sonnet', effort: 'medium' });
  });
});

describe('the server', () => {
  let server: RunningServer;
  let base: string;

  beforeAll(() => {
    server = startServer({ store: testStore(), port: 0, webDist: tempDir() });
    base = `http://localhost:${server.port}`;
  });
  afterAll(() => server.stop());

  test('keeps the setup of each helper, set one at a time from Settings', async () => {
    expect(await (await fetch(`${base}/api/settings/helpers`)).json()).toEqual(RECOMMENDED_HELPERS);
    const opus = { model: 'opus', effort: 'high' };
    const saved = await put('rewrite', opus);
    expect(await saved.json()).toEqual({ ...RECOMMENDED_HELPERS, rewrite: opus });
    expect(await (await fetch(`${base}/api/settings/helpers`)).json()).toMatchObject({ rewrite: opus });
  });

  test('refuses an effort a short answer is not offered, and a helper it does not have', async () => {
    const tooMuch = await put('rewrite', { model: 'opus', effort: 'max' });
    expect(tooMuch.status).toBe(400);
    expect(await tooMuch.json()).toMatchObject({ error: 'Invalid effort "max", expected one of: low, medium, high' });
    expect((await put('chat', { model: 'opus', effort: 'low' })).status).toBe(400);
  });

  function put(helper: string, setup: object): Promise<Response> {
    return fetch(`${base}/api/settings/helpers/${helper}`, { method: 'PUT', body: JSON.stringify(setup) });
  }
});

// The model and the effort the fake Claude Code was last started with.
function asked(dir: string): { model: string; effort: string } {
  const args = readFileSync(join(dir, 'args'), 'utf8').split('\n');
  const after = (option: string) => args[args.indexOf(option) + 1] ?? '';
  return { model: after('--model'), effort: after('--effort') };
}

// Keeps its arguments and answers a branch name.
const CLAUDE = `#!/bin/sh
printf '%s\\n' "$@" > "\${0%/*}/args"
cat > /dev/null
echo '{"type":"result","subtype":"success","is_error":false,"structured_output":{"slug":"chart-flicker"}}'
`;
