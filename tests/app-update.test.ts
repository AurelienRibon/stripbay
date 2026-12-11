import { describe, expect, test } from 'bun:test';
import type { Subprocess } from 'bun';
import { chmodSync, constants, copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { appUpdateSteps } from '../src/update/app-update';
import { tempDir } from './helpers';

// The steps that bring a new Stripbay.app into service, on bundles that only carry a mark, and a binary that is a
// shell script: where the swap leaves each app, and what a new app that fails leaves behind.

describe.concurrent('a new Stripbay.app', () => {
  test('takes the place of the app in service whole, and nothing is left aside', async () => {
    const { folder, app, steps } = placed();
    await steps.swap();
    expect(mark(app)).toBe('new');
    expect(readdirSync(folder)).toEqual(['Stripbay.app']);
  });

  test('has its binary loaded on the database of the home before the swap', async () => {
    const { home, next, steps } = placed();
    binary(next, `[ "$*" = "serve --preflight" ] && [ "$STRIPBAY_HOME" = "${home}" ]`);
    await steps.preflight();
  });

  test('whose binary does not start is discarded, the app in service stays', async () => {
    const { folder, app, next, steps } = placed();
    binary(next, 'echo "no such column: tickets.slug" >&2; exit 1');
    await expect(steps.preflight()).rejects.toThrow('the new app does not start: no such column: tickets.slug');
    expect(readdirSync(folder)).toEqual(['Stripbay.app']);
    expect(mark(app)).toBe('in service');
  });

  // macOS refuses the microphone to a menu bar host whose app is gone from the disk: dictation records silence.
  test.skipIf(process.platform !== 'darwin')(
    'leaves the app it replaced aside while a host runs from it, until an update finds it unused',
    async () => {
      const { folder, app, steps } = placed();
      const host = await hostRunning(app);
      await steps.swap();
      const aside = join(folder, '.stripbay-update');
      const [previous] = readdirSync(aside);
      expect(readdirSync(aside)).toEqual([expect.stringMatching(/^previous-\d+-Stripbay\.app$/)]);
      expect(mark(join(aside, previous ?? ''))).toBe('in service');
      host.kill();
      await host.exited;
      await expect(steps.build()).rejects.toThrow(/^Stripbay\.app does not build: /);
      expect(readdirSync(folder)).toEqual(['Stripbay.app']);
    },
  );

  test('that does not build leaves the app in service, and nothing aside, not even the leftovers of a crash', async () => {
    const { folder, app, steps } = placed(); // its checkout has no build script
    await expect(steps.build()).rejects.toThrow(/^Stripbay\.app does not build: /);
    expect(readdirSync(folder)).toEqual(['Stripbay.app']);
    expect(mark(app)).toBe('in service');
  });
});

// The app in service and a new one aside, as the build leaves it.
function placed() {
  const folder = tempDir();
  const home = tempDir();
  const app = join(folder, 'Stripbay.app');
  const next = join(folder, '.stripbay-update', 'Stripbay.app');
  bundle(app, 'in service');
  bundle(next, 'new');
  const steps = appUpdateSteps(tempDir(), app, home, async () => {});
  return { folder, home, app, next, steps };
}

function bundle(path: string, mark: string): void {
  mkdirSync(join(path, 'Contents'), { recursive: true });
  writeFileSync(join(path, 'Contents', 'mark'), mark);
}

function mark(bundle: string): string {
  return readFileSync(join(bundle, 'Contents', 'mark'), 'utf8');
}

// The menu bar host of the app, running from its executable: a clone of bun (macOS kills a copy of a system binary),
// once it says it runs.
async function hostRunning(bundle: string): Promise<Subprocess<'ignore', 'pipe'>> {
  const executable = join(bundle, 'Contents', 'MacOS', 'Stripbay');
  mkdirSync(dirname(executable), { recursive: true });
  copyFileSync(process.execPath, executable, constants.COPYFILE_FICLONE);
  const host = Bun.spawn([executable, '-e', 'console.log("up"); setTimeout(() => {}, 60_000)'], { stdout: 'pipe' });
  await host.stdout.getReader().read();
  return host;
}

function binary(bundle: string, script: string): void {
  const path = join(bundle, 'Contents', 'Helpers', 'stripbay');
  mkdirSync(join(bundle, 'Contents', 'Helpers'), { recursive: true });
  writeFileSync(path, `#!/bin/sh\n${script}\n`);
  chmodSync(path, 0o755);
}
