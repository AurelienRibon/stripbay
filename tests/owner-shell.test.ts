import { describe, expect, test } from 'bun:test';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { shellEnv, takeOwnerShellEnv } from '../src/server/owner-shell';
import { tempDir } from './helpers';

const BARE = { HOME: '/Users/someone', PATH: '/usr/bin:/bin' };

describe("The owner's shell", () => {
  test('gives its PATH and its locale to a server started outside a shell', async () => {
    const env: NodeJS.ProcessEnv = { ...BARE };
    const shell = fakeShell([
      'echo welcome',
      'echo __stripbay_env__',
      'echo PATH=/opt/bin:/usr/bin',
      'echo LANG=C.UTF-8',
      'echo SECRET=x',
    ]);
    await takeOwnerShellEnv(env, shell);
    expect(env).toEqual({ HOME: '/Users/someone', PATH: '/opt/bin:/usr/bin', LANG: 'C.UTF-8' });
  });

  test('is not asked by a server started from a shell', async () => {
    const env: NodeJS.ProcessEnv = { ...BARE, SHLVL: '1' };
    await takeOwnerShellEnv(env, '/nowhere/shell');
    expect(env.PATH).toBe(BARE.PATH);
  });

  test('leaves the environment as it is when it fails or tells no PATH', async () => {
    const env: NodeJS.ProcessEnv = { ...BARE };
    const failing = fakeShell(['echo __stripbay_env__', 'echo PATH=/opt/bin', 'exit 3']);
    await expect(takeOwnerShellEnv(env, failing)).rejects.toThrow('did not tell its PATH (exit code 3)');
    const pathless = fakeShell(['echo __stripbay_env__', 'echo LANG=C.UTF-8']);
    await expect(takeOwnerShellEnv(env, pathless)).rejects.toThrow('did not tell its PATH');
    expect(env).toEqual(BARE);
  });

  test('is read after the mark only: what it wrote while starting is not its environment', () => {
    expect(shellEnv('PATH=/motd\n__stripbay_env__\nHOME=/h\nPATH=/a:/b\nLANG=fr_FR.UTF-8\n')).toEqual({
      PATH: '/a:/b',
      LANG: 'fr_FR.UTF-8',
    });
    expect(shellEnv('PATH=/a:/b\n')).toEqual({});
    expect(shellEnv('__stripbay_env__\nPATH=/a\nLANG=\n')).toEqual({ PATH: '/a' });
  });
});

// A shell that ignores its arguments and runs these lines.
function fakeShell(lines: string[]): string {
  const path = join(tempDir(), 'shell');
  writeFileSync(path, ['#!/bin/sh', ...lines, ''].join('\n'));
  chmodSync(path, 0o755);
  return path;
}
