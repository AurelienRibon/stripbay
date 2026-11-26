import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../src/core/apps';
import { USER } from '../src/core/context';
import { openStore, type Store } from '../src/core/db';
import { createTicket } from '../src/core/tickets';
import type { NewApp, TicketDetail } from '../src/core/types';
import { runCli, tempDir } from './helpers';

describe.concurrent('CLI', () => {
  test('runs the agent workflow with compact text output', async () => {
    const home = tempDir();
    const repo = realpathSync(tempDir());
    mkdirSync(join(repo, 'src'));
    const run = (args: string[], sessionId?: string) => runCli(home, args, { cwd: join(repo, 'src'), sessionId });

    expect(
      (await run(['app', 'add', 'storm', '--name', 'STORM', '--prefix', 'STORM', '--path', repo, '--tag', 'ui'])).code,
    ).toBe(0);
    expect((await run(['add', 'Fix chart glitch', '-t', 'bug', '-p', 'high', '--tag', 'ui'])).stdout).toBe(
      'Created STORM-1 (bug, high, todo) http://localhost:7878/t/STORM-1\n',
    );
    createTicket(openStore(home), { app: 'storm', title: 'Save charts' }, USER);

    const claimed = await run(['next', '--claim'], 'session-1');
    expect(claimed.stdout.split('\n')[0]).toBe('# STORM-1 [bug · high · doing] Fix chart glitch');

    writeFileSync(join(repo, 'src', 'shot.png'), 'png');
    const logged = await run(['log', 'storm-1', 'progress', 'Reproduced', '--attach', 'shot.png::before'], 'session-1');
    expect(logged.stdout).toMatch(/^Logged progress e\d+ on STORM-1, 1 artifact\n$/);

    const [list, shown] = await Promise.all([run(['list']), run(['show', 'STORM-1'])]);
    expect(list.stdout).toBe(
      [
        'STORM-1  bug      high    doing    Fix chart glitch  (1 event, 1 artifact)',
        'STORM-2  feature  normal  todo     Save charts',
        '',
      ].join('\n'),
    );
    expect(shown.stdout).toContain('app: storm · branch: - · tags: ui (app tags: ui)');
    expect(shown.stdout).toContain('progress (agent) Reproduced');
    expect(shown.stdout).toContain(`artifact: shot.png (image) "before" → ${join(home, 'artifacts', 'STORM-1')}/`);

    const done = await run(['done', 'STORM-1', 'Fixed', '--body', '- debounced\n- tested'], 'session-1');
    expect(done.stdout).toMatch(
      /^STORM-1 handed over for review \(e\d+\) http:\/\/localhost:7878\/t\/STORM-1\nNo pull request: /,
    );

    const detail: TicketDetail = JSON.parse((await run(['show', 'STORM-1', '--json'])).stdout);
    expect(detail.sessions[0]?.sessionId).toBe('session-1');
    expect(detail.events.at(-2)).toMatchObject({ kind: 'summary', body: '- debounced\n- tested' });
    expect(detail.status).toBe('review');
  }, 30_000);

  test('reads the body from stdin and reports errors on one line with exit code 1', async () => {
    const { home } = storeWith(LUCK);
    await runCli(home, ['add', 'luck', 'From stdin', '--body-file', '-'], { stdin: '# Title\nbody' });
    const [shown, missing, noApp, badKind] = await Promise.all([
      runCli(home, ['show', 'luck-1']),
      runCli(home, ['show', 'LUCK-9']),
      runCli(home, ['add', 'No app here']),
      runCli(home, ['log', 'LUCK-1', 'progres', 'x']),
    ]);
    expect(shown.stdout).toContain('# Title\nbody');

    expect(missing).toEqual({ code: 1, stdout: '', stderr: 'docket: Ticket LUCK-9 not found\n' });
    expect(noApp.code).toBe(1);
    expect(noApp.stderr).toStartWith('docket: No app is registered for');
    expect(badKind.stderr).toBe(
      'docket: Invalid kind "progres", expected one of: progress, problem, solution, decision\n',
    );
  }, 30_000);

  test('keeps tickets to the tags of their app, which only the app settings change', async () => {
    const store = storeWith({ key: 'storm', name: 'STORM', prefix: 'STORM', tags: ['ingest', 'health'] });
    createTicket(store, { app: 'storm', title: 'Alerts', tags: ['health'] }, USER);
    const run = (args: string[]) => runCli(store.home, args);

    const refused = await run(['edit', 'STORM-1', '--tag', 'inconnu']);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('Unknown tag "inconnu" for storm, its tags: ingest, health');

    expect((await run(['app', 'edit', 'storm', '--rename-tag', 'health:alerts'])).code).toBe(0);
    const [apps, shown, badRename] = await Promise.all([
      run(['apps']),
      run(['show', 'STORM-1']),
      run(['app', 'edit', 'storm', '--rename-tag', 'nope:x']),
    ]);
    expect(apps.stdout).toContain('tags: ingest, alerts');
    expect(shown.stdout).toContain('tags: alerts (app tags: ingest, alerts)');
    expect(badRename.stderr).toContain(
      'Invalid --rename-tag "nope:x": expected <tag>:<new name>, tags: ingest, alerts',
    );
  });

  // `add -h` prints the help and creates nothing: the next ticket is LUCK-2.
  test('treats only real flags as help, and values after -- as positionals', async () => {
    const { home } = storeWith(LUCK);
    expect((await runCli(home, ['add', 'luck', 'Help body', '--body', '-h'])).stdout).toStartWith('Created LUCK-1');
    const [shown, help, bogus] = await Promise.all([
      runCli(home, ['show', 'luck-1']),
      runCli(home, ['add', 'luck', '-h']),
      runCli(home, ['list', '--bogus']),
    ]);
    expect(shown.stdout).toContain('\n-h\n');
    expect(help.stdout).toStartWith('  docket add [app]');
    expect(bogus.stderr).toBe('docket: Unknown option "--bogus"\n');
    expect((await runCli(home, ['add', 'luck', '--', '-5% load time'])).stdout).toStartWith('Created LUCK-2');
  }, 30_000);

  test('marks private apps in the app list and edits the flag', async () => {
    const { home } = storeWith({ key: 'storm', name: 'STORM', prefix: 'STORM' });
    await runCli(home, ['app', 'add', 'luck', '--name', 'Luck', '--prefix', 'LUCK', '--private']);
    const [apps, both] = await Promise.all([
      runCli(home, ['apps']),
      runCli(home, ['app', 'edit', 'luck', '--private', '--public']),
    ]);
    expect(apps.stdout).toBe(
      [
        'luck   LUCK   Luck (no open ticket)  private  no path',
        'storm  STORM  STORM (no open ticket)  no path',
        '',
      ].join('\n'),
    );
    expect(both.stderr).toBe('docket: Use either --private or --public, not both\n');

    await runCli(home, ['app', 'edit', 'luck', '--public']);
    expect((await runCli(home, ['apps'])).stdout).not.toContain('private');
  }, 30_000);

  test('renames an app and its tickets, which answer to their former id', async () => {
    const store = storeWith({ key: 'pitch', name: 'STORM Pitch', prefix: 'STORM' });
    createTicket(store, { app: 'pitch', title: 'Deck' }, USER);
    expect((await runCli(store.home, ['app', 'edit', 'pitch', '--key', 'stpi', '--prefix', 'stpi'])).stdout).toBe(
      'Updated app stpi, tickets are now STPI-1, STPI-2...\n',
    );
    const [shown, listed] = await Promise.all([
      runCli(store.home, ['show', 'STORM-1']),
      runCli(store.home, ['list', 'stpi']),
    ]);
    expect(shown.stdout).toContain('STPI-1 [feature');
    expect(listed.stdout).toContain('STPI-1');
  }, 30_000);

  test('splits a link from its label on the last "::" and validates PR URLs', async () => {
    const store = storeWith(LUCK);
    createTicket(store, { app: 'luck', title: 'Links' }, USER);
    const [linked, badPr] = await Promise.all([
      runCli(store.home, [
        'log',
        'LUCK-1',
        'progress',
        'Dev server up',
        '--link',
        'http://[::1]:5173/::Dev server',
        '--link',
        'http://[::1]:5173/',
      ]),
      runCli(store.home, ['pr', 'javascript:alert(1)', 'LUCK-1']),
    ]);
    expect(linked.stderr).toBe('');
    const detail: TicketDetail = JSON.parse((await runCli(store.home, ['show', 'LUCK-1', '--json'])).stdout);
    expect(detail.events.at(-1)?.artifacts.map((artifact) => [artifact.url, artifact.name])).toEqual([
      ['http://[::1]:5173/', 'Dev server'],
      ['http://[::1]:5173/', 'http://[::1]:5173/'],
    ]);
    expect(badPr.stderr).toBe(
      'docket: Invalid PR URL "javascript:alert(1)": expected https://github.com/<owner>/<repo>/pull/<number>\n',
    );
  }, 30_000);

  test('prints the reference', async () => {
    const [help, claimHelp] = await Promise.all([runCli(tempDir(), ['help']), runCli(tempDir(), ['claim', '--help'])]);
    for (const command of [
      'next --claim',
      'docket log',
      'docket blocked',
      'docket request',
      'docket done',
      'docket open',
    ]) {
      expect(help.stdout).toContain(command);
    }
    expect(claimHelp.stdout).toContain('docket claim <id>... [--force]');
  });
});

const LUCK: NewApp = { key: 'luck', name: 'Luck', prefix: 'LUCK' };

// A fresh data dir holding one app, as `docket app add` leaves it.
function storeWith(app: NewApp): Store {
  const store = openStore(tempDir());
  createApp(store, app);
  return store;
}
