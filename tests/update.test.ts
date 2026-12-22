import { afterEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { JournalNote } from '../src/core/stripbay-journal';
import { StripbayError } from '../src/core/errors';
import { headOf, pullMain, selfUpdateRoot } from '../src/update/checkout';
import { appDeployment, type AppUpdateSteps } from '../src/update/app-update';
import { sourcesDeployment, startUpdater, type Updater, type UpdateSteps } from '../src/update/updater';
import { tempDir } from './helpers';
import { commitAsync, gitAsync, pushAsync, repos } from './repos';

const NEVER_MS = 10 * 60_000;
const updaters: Updater[] = [];
afterEach(() => {
  for (const updater of updaters.splice(0)) updater.stop();
});

describe.concurrent('self update', () => {
  test('does nothing while the checkout is on origin/main', async () => {
    const { checkout } = repos();
    const { updater, calls, changes, journaled } = start(checkout);
    await updater.check();
    expect(updater.status()).toMatchObject({ state: 'current', message: '', commit: await headOf(checkout) });
    expect(calls).toEqual([]);
    expect(changes.count).toBe(0);
    expect(journaled()).toEqual([]);
  });

  test('pulls a UI change and rebuilds the UI, without restarting', async () => {
    const { checkout, author } = repos();
    const { updater, calls, changes, notes, journaled } = start(checkout);
    await updater.check();
    const pushed = await pushAsync(author, { 'web/src/App.vue': 'new ui' });
    await updater.check();
    expect(await headOf(checkout)).toBe(pushed);
    expect(calls).toEqual(['build']);
    expect(updater.status()).toMatchObject({ state: 'current', commit: pushed });
    expect(changes.count).toBeGreaterThan(0);
    const short = pushed.slice(0, 7);
    expect(journaled()).toEqual([
      `action: New version on main: ${short}`,
      'action: Built the UI',
      `action: In service: ${short}`,
    ]);
    expect(notes[0]?.detail).toContain(short);
    expect(notes[1]?.detail).toBe('built');
    expect(notes.every((note) => note.source === 'update')).toBe(true);
  });

  test('restarts on a server change, after proving the new code starts', async () => {
    const { checkout, author } = repos();
    const { updater, calls, journaled } = start(checkout);
    await updater.check();
    const pushed = await pushAsync(author, { 'src/server/main.ts': 'new server' });
    await updater.check();
    expect(calls).toEqual(['preflight', 'restart']);
    expect(journaled().at(-1)).toBe(`action: Restarting on ${pushed.slice(0, 7)}`);
  });

  test('installs changed dependencies first, and rebuilds the UI for the code it shares with the server', async () => {
    const { checkout, author } = repos();
    const { updater, calls, journaled } = start(checkout);
    await updater.check();
    await pushAsync(author, { 'package.json': '{"v":2}', 'web/bun.lock': 'v2', 'src/core/types.ts': 'shared' });
    await updater.check();
    expect(calls).toEqual(['install root', 'install web', 'build', 'preflight', 'restart']);
    expect(journaled().slice(1, 3)).toEqual([
      'action: Installed the dependencies',
      'action: Installed the dependencies of the UI',
    ]);
  });

  test('leaves a checkout with uncommitted changes alone, and says so, until it is clean', async () => {
    const { checkout, author } = repos();
    const { updater, calls, journaled } = start(checkout);
    await updater.check();
    const before = await headOf(checkout);
    writeFileSync(join(checkout, 'README.md'), 'work in progress');
    writeFileSync(join(checkout, 'untracked.txt'), 'not in the way');
    const pushed = await pushAsync(author, { 'web/src/App.vue': 'new ui' });
    await updater.check();
    expect(updater.status()).toMatchObject({
      state: 'blocked',
      message: 'the main checkout has uncommitted changes',
      commit: before,
    });
    expect(await headOf(checkout)).toBe(before);
    expect(calls).toEqual([]);
    await updater.check();
    expect(journaled()).toEqual(['problem: Update blocked: the main checkout has uncommitted changes']);

    await gitAsync(checkout, 'checkout', '--', 'README.md');
    await updater.check();
    expect(updater.status()).toMatchObject({ state: 'current', commit: pushed });
  });

  test('answers a check asked now with why it is blocked', async () => {
    const { checkout, author } = repos();
    const { updater } = start(checkout);
    await updater.check();
    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'feature');
    await pushAsync(author, { 'src/server/main.ts': 'new server' });
    expect(await updater.checkNow()).toMatchObject({
      state: 'blocked',
      message: 'the main checkout is on branch feature, not on main',
    });
  });

  test('leaves a checkout that is not on main alone', async () => {
    const { checkout, author } = repos();
    const { updater, calls } = start(checkout);
    await updater.check();
    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'feature');
    await pushAsync(author, { 'src/server/main.ts': 'new server' });
    await updater.check();
    expect(updater.status()).toMatchObject({
      state: 'blocked',
      message: 'the main checkout is on branch feature, not on main',
    });
    expect(calls).toEqual([]);
  });

  test('refuses to move a main that has commits of its own', async () => {
    const { checkout, author } = repos();
    const { updater } = start(checkout);
    await updater.check();
    await commitAsync(checkout, { 'local.txt': 'local' });
    await pushAsync(author, { 'web/src/App.vue': 'new ui' });
    await updater.check();
    expect(updater.status().message).toBe('main has local commits that are not on origin');
  });

  test('keeps the previous version when the build fails, and tries again only on a new commit', async () => {
    const { checkout, author } = repos();
    const { updater, calls, fail, notes } = start(checkout);
    await updater.check();
    const served = await headOf(checkout);
    fail.build = 'error TS2322: type mismatch in App.vue';
    const broken = await pushAsync(author, { 'web/src/App.vue': 'broken', 'src/server/main.ts': 'new server' });
    await updater.check();
    expect(notes.at(-1)).toMatchObject({
      kind: 'problem',
      title: `Update to ${broken.slice(0, 7)} failed: error TS2322: type mismatch in App.vue`,
      detail: 'error TS2322: type mismatch in App.vue\n\nvite build\nerror TS2322: type mismatch in App.vue',
    });
    expect(updater.status()).toMatchObject({
      state: 'failed',
      message: 'error TS2322: type mismatch in App.vue',
      commit: served,
    });
    expect(calls).toEqual(['build']);
    await updater.check();
    expect(calls).toEqual(['build']);

    fail.build = null;
    const fixed = await pushAsync(author, { 'web/src/App.vue': 'fixed' });
    await updater.check();
    expect(calls).toEqual(['build', 'build', 'preflight', 'restart']);
    expect(updater.status()).toMatchObject({ state: 'current', commit: fixed });
  });

  test('brings into service a commit someone else pulled', async () => {
    const { checkout, author } = repos();
    const { updater, calls } = start(checkout);
    await updater.check();
    await pushAsync(author, { 'web/src/App.vue': 'new ui' });
    await gitAsync(checkout, 'pull', '--quiet', '--ff-only');
    await updater.check();
    expect(calls).toEqual(['build']);
  });

  test('only follows main from the main worktree of a repository', async () => {
    const { checkout } = repos();
    expect(await selfUpdateRoot(checkout)).toBe(checkout);
    const linked = join(tempDir(), 'linked');
    await gitAsync(checkout, 'worktree', 'add', '--quiet', linked, '-b', 'agent');
    expect(await selfUpdateRoot(linked)).toBeNull();
    expect(await selfUpdateRoot(tempDir())).toBeNull();
  });
});

describe.concurrent('self update of Stripbay.app', () => {
  test('rebuilds the app on any new commit, proves it starts, swaps it in and restarts on it', async () => {
    const { checkout, author } = repos();
    const { updater, calls, journaled, notes } = startApp(checkout, await headOf(checkout));
    await updater.check();
    expect(calls).toEqual([]);
    const pushed = await pushAsync(author, { 'README.md': 'docs only' });
    await updater.check();
    expect(calls).toEqual(['build', 'preflight', 'swap', 'restart']);
    const short = pushed.slice(0, 7);
    expect(journaled()).toEqual([
      `action: New version on main: ${short}`,
      'action: Built Stripbay.app',
      `action: Restarting on ${short}`,
    ]);
    expect(notes[1]?.detail).toBe('Stripbay.app (61 MB, signed)');
  });

  test('serves the commit its binary was built from: an app older than its checkout is rebuilt at once', async () => {
    const { checkout, author } = repos();
    const builtFrom = await headOf(checkout);
    await pushAsync(author, { 'src/server/main.ts': 'merged while the app was off' });
    await gitAsync(checkout, 'pull', '--quiet', '--ff-only');
    const { updater, calls } = startApp(checkout, builtFrom);
    await updater.check();
    expect(calls).toEqual(['build', 'preflight', 'swap', 'restart']);
  });

  test('keeps the app in service when the new one does not build or start, and says why', async () => {
    const { checkout, author } = repos();
    const builtFrom = await headOf(checkout);
    const { updater, calls, fail, journaled } = startApp(checkout, builtFrom);
    await updater.check();
    fail.build = 'error: cannot find type in scope';
    const broken = await pushAsync(author, { 'src/desktop/host.swift': 'broken' });
    await updater.check();
    expect(calls).toEqual(['build']);
    expect(updater.status()).toMatchObject({ state: 'failed', message: fail.build, commit: builtFrom });
    expect(journaled().at(-1)).toBe(`problem: Update to ${broken.slice(0, 7)} failed: ${fail.build}`);

    fail.build = null;
    fail.preflight = 'the new app does not start: no such column: tickets.slug';
    await pushAsync(author, { 'src/desktop/host.swift': 'fixed', 'src/core/db.ts': 'broken upgrade' });
    await updater.check();
    expect(calls).toEqual(['build', 'build', 'preflight']);
    expect(updater.status()).toMatchObject({ state: 'failed', message: fail.preflight, commit: builtFrom });
  });

  test('answers a check asked now as soon as it knows, not at the end of the update it starts', async () => {
    const { checkout, author } = repos();
    const builtFrom = await headOf(checkout);
    const { updater, hold } = startApp(checkout, builtFrom);
    await updater.check();
    expect(await updater.checkNow()).toMatchObject({ state: 'current', commit: builtFrom });

    await pushAsync(author, { 'src/server/a.ts': 'merged' });
    const release = hold();
    expect(await updater.checkNow()).toMatchObject({ state: 'updating', commit: builtFrom });
    expect(await updater.checkNow()).toMatchObject({ state: 'updating' }); // the update underway, not a new check
    release();
  });

  test('holds its checkout while an app builds: the pull after the next merge waits, and its commit comes next', async () => {
    const { checkout, author } = repos();
    const { updater, calls, hold } = startApp(checkout, await headOf(checkout));
    await updater.check(); // the one it starts with, over before the merge
    const first = await pushAsync(author, { 'src/server/a.ts': 'first merge' });
    const release = hold();
    const updating = updater.check();
    while (!calls.includes('build')) await Bun.sleep(10);

    const second = await pushAsync(author, { 'src/server/b.ts': 'second merge' });
    let pulled = false;
    const pull = pullMain(checkout).finally(() => (pulled = true));
    await Bun.sleep(200);
    expect([pulled, await headOf(checkout)]).toEqual([false, first]);

    release();
    await updating;
    expect(await pull).toEqual({ state: 'pulled', from: first, to: second });
    expect(updater.status()).toMatchObject({ state: 'current', commit: first });
    await updater.check();
    expect(updater.status()).toMatchObject({ state: 'current', commit: second });
    expect(calls.filter((call) => call === 'swap')).toHaveLength(2);
  });
});

describe.concurrent('pulling a checkout', () => {
  test('fast-forwards a clean main to origin/main', async () => {
    const { checkout, author } = repos();
    const before = await headOf(checkout);
    const pushed = await pushAsync(author, { 'src/chart.ts': 'merged' });
    expect(await pullMain(checkout)).toEqual({ state: 'pulled', from: before, to: pushed });
    expect(await headOf(checkout)).toBe(pushed);
  });

  test('pulls a checkout once at a time: the pull asked meanwhile finds it done', async () => {
    const { checkout, author } = repos();
    const pushed = await pushAsync(author, { 'src/chart.ts': 'merged' });
    const said: string[] = [];
    const pulls = await Promise.all([1, 2, 3].map(() => pullMain(`${checkout}/`, (output) => said.push(output))));
    expect(pulls.map((pull) => pull.state)).toEqual(['pulled', 'current', 'current']);
    expect(said).toEqual([]);
    expect(await headOf(checkout)).toBe(pushed);
  });

  test('works with what was last fetched when the fetch fails, and tells what git said', async () => {
    const { checkout } = repos();
    await gitAsync(checkout, 'remote', 'set-url', 'origin', join(tempDir(), 'gone'));
    const said: string[] = [];
    expect(await pullMain(checkout, (output) => said.push(output))).toEqual({ state: 'current' });
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('gone');
  });

  test('never forces: another branch, uncommitted changes and local commits are kept as they are', async () => {
    const cases: [string, (checkout: string) => Promise<unknown>][] = [
      [
        'the main checkout is on branch feature, not on main',
        (dir) => gitAsync(dir, 'checkout', '--quiet', '-b', 'feature'),
      ],
      [
        'the main checkout has uncommitted changes',
        async (dir) => writeFileSync(join(dir, 'README.md'), 'in progress'),
      ],
      ['main has local commits that are not on origin', (dir) => commitAsync(dir, { 'local.txt': 'local' })],
    ];
    for (const [why, prepare] of cases) {
      const { checkout, author } = repos();
      await prepare(checkout);
      const before = await headOf(checkout);
      await pushAsync(author, { 'src/chart.ts': 'merged' });
      expect(await pullMain(checkout)).toEqual({ state: 'kept', why });
      expect(await headOf(checkout)).toBe(before);
    }
    const dirty = repos().checkout;
    writeFileSync(join(dirty, 'README.md'), 'in progress');
    expect(await pullMain(dirty)).toEqual({ state: 'current' }); // nothing to pull: uncommitted work is no reason to complain
  });
});

// An updater on the checkout whose steps only record that they ran, or fail with the given reason. What it
// journals is kept as "kind: title".
function start(checkout: string) {
  const calls: string[] = [];
  const changes = { count: 0 };
  const notes: JournalNote[] = [];
  const fail: { build: string | null } = { build: null };
  const steps: UpdateSteps = {
    async install(where) {
      calls.push(`install ${where}`);
      return `installed ${where}`;
    },
    async buildWeb() {
      calls.push('build');
      if (fail.build) throw new StripbayError('failed', fail.build, `vite build\n${fail.build}`);
      return 'built';
    },
    preflight: async () => void calls.push('preflight'),
    restart: async () => void calls.push('restart'),
  };
  const hooks = { onChange: () => changes.count++, journal: (note: JournalNote) => notes.push(note) };
  const updater = startUpdater(checkout, sourcesDeployment(checkout, steps), hooks, NEVER_MS);
  updaters.push(updater);
  const journaled = () => notes.map((note) => `${note.kind}: ${note.title}`);
  return { updater, calls, changes, fail, notes, journaled };
}

// The same for Stripbay.app built from `builtFrom` that follows the checkout.
function startApp(checkout: string, builtFrom: string) {
  const calls: string[] = [];
  const notes: JournalNote[] = [];
  const fail: { build: string | null; preflight: string | null } = { build: null, preflight: null };
  let gate: Promise<void> | null = null;
  // The next build waits until the function returned is called.
  const hold = () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    gate = promise;
    return resolve;
  };
  const steps: AppUpdateSteps = {
    async build() {
      calls.push('build');
      await gate;
      if (fail.build) throw new StripbayError('failed', fail.build, `swiftc\n${fail.build}`);
      return 'Stripbay.app (61 MB, signed)';
    },
    async preflight() {
      calls.push('preflight');
      if (fail.preflight) throw new StripbayError('failed', fail.preflight);
    },
    swap: async () => void calls.push('swap'),
    restart: async () => void calls.push('restart'),
  };
  const hooks = { onChange: () => {}, journal: (note: JournalNote) => notes.push(note) };
  const updater = startUpdater(checkout, appDeployment(builtFrom, steps), hooks, NEVER_MS);
  updaters.push(updater);
  const journaled = () => notes.map((note) => `${note.kind}: ${note.title}`);
  return { updater, calls, fail, hold, notes, journaled };
}
