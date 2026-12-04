import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../src/core/apps';
import { USER } from '../src/core/context';
import { openStore, type Store } from '../src/core/db';
import { createTicket } from '../src/core/tickets';
import type { NewApp, TicketDetail } from '../src/core/types';
import { runCli, tempDir } from './helpers';

describe.concurrent('CLI', () => {
  test('schedules a ticket to start its agent at a set time, in a zone it names', async () => {
    const home = tempDir();
    const env = { TZ: 'Europe/Paris' };
    const run = (args: string[]) => runCli(home, args, { env });
    await run(['app', 'add', 'stoic', '--name', 'STOIC', '--prefix', 'STOIC']);
    writeFileSync(join(home, '.env'), 'SCHEDULED_AGENT_MODEL=claude-sonnet-5-5\nSCHEDULED_AGENT_EFFORT=high\n');

    const added = await run([
      'add',
      'stoic',
      'Check the T+1 decoding',
      '--start-at',
      '2099-11-30 18:00 America/New_York',
    ]);
    expect(added.stdout.split('\n')[1]).toBe(
      'Its agent starts 2099-12-01 00:00 Europe/Paris, Sonnet 5.5 at high effort',
    );
    expect((await run(['list', 'stoic'])).stdout).toContain(
      'Check the T+1 decoding  starts 2099-12-01 00:00 Europe/Paris',
    );
    expect((await run(['show', 'STOIC-1'])).stdout).toContain(
      'scheduled: 2099-12-01 00:00 Europe/Paris, Sonnet 5.5 at high effort (Docket launches it then',
    );
    expect((await run(['next', 'stoic'])).stdout).toBe(
      'No todo ticket in stoic. Not ready: STOIC-1 (starts by itself 2099-12-01 00:00 Europe/Paris).\n',
    );

    const moved = await run(['edit', 'STOIC-1', '--start-at', '2099-12-02 09:30']);
    expect(moved.stdout.split('\n')[1]).toBe(
      'Its agent starts 2099-12-02 09:30 Europe/Paris, Sonnet 5.5 at high effort',
    );
    expect((await run(['edit', 'STOIC-1', '--start-at', 'none'])).stdout).toContain(
      'STOIC-1 starts no agent by itself anymore',
    );
    expect((await run(['add', 'stoic', 'Too late', '--start-at', '2020-01-01 09:00'])).stderr).toBe(
      'docket: 2020-01-01 09:00 Europe/Paris is past\n',
    );
    expect((await run(['list', 'stoic'])).stdout).not.toContain('Too late');
  });

  test('runs the agent workflow with compact text output', async () => {
    const home = tempDir();
    const repo = realpathSync(tempDir());
    mkdirSync(join(repo, 'src'));
    const run = (args: string[], sessionId?: string) => runCli(home, args, { cwd: join(repo, 'src'), sessionId });

    expect(
      (await run(['app', 'add', 'stoic', '--name', 'STOIC', '--prefix', 'STOIC', '--path', repo, '--tag', 'ui'])).code,
    ).toBe(0);
    expect((await run(['add', 'Fix chart glitch', '-t', 'bug', '-p', 'high', '--tag', 'ui'])).stdout).toBe(
      'Created STOIC-1 (bug, high, todo) http://localhost:7878/t/STOIC-1\n',
    );
    createTicket(openStore(home), { app: 'stoic', title: 'Save charts' }, USER);

    const claimed = await run(['next', '--claim'], 'session-1');
    expect(claimed.stdout.split('\n')[0]).toBe('# STOIC-1 [bug · high · doing] Fix chart glitch');

    writeFileSync(join(repo, 'src', 'shot.png'), 'png');
    const logged = await run(['log', 'stoic-1', 'progress', 'Reproduced', '--attach', 'shot.png::before'], 'session-1');
    expect(logged.stdout).toMatch(/^Logged progress e\d+ on STOIC-1, 1 artifact\n$/);

    const [list, shown] = await Promise.all([run(['list']), run(['show', 'STOIC-1'])]);
    expect(list.stdout).toBe(
      [
        'STOIC-1  bug      high    doing    Fix chart glitch  (1 event, 1 artifact)',
        'STOIC-2  feature  normal  todo     Save charts',
        '',
      ].join('\n'),
    );
    expect(shown.stdout).toContain('app: stoic · branch: - · tags: ui (app tags: ui)');
    expect(shown.stdout).toContain('progress (agent) Reproduced');
    expect(shown.stdout).toContain(`artifact: shot.png (image) "before" → ${join(home, 'artifacts', 'STOIC-1')}/`);

    const done = await run(['done', 'STOIC-1', 'Fixed', '--body', '- debounced\n- tested'], 'session-1');
    expect(done.stdout).toMatch(
      /^STOIC-1 handed over for review \(e\d+\) http:\/\/localhost:7878\/t\/STOIC-1\nNo pull request: /,
    );

    const detail: TicketDetail = JSON.parse((await run(['show', 'STOIC-1', '--json'])).stdout);
    expect(detail.sessions[0]?.sessionId).toBe('session-1');
    expect(detail.events.at(-2)).toMatchObject({ kind: 'summary', body: '- debounced\n- tested' });
    expect(detail.status).toBe('review');
  }, 30_000);

  test('reads the body from stdin and reports errors on one line with exit code 1', async () => {
    const { home } = storeWith(LOTO);
    await runCli(home, ['add', 'loto', 'From stdin', '--body-file', '-'], { stdin: '# Title\nbody' });
    const [shown, missing, noApp, badKind] = await Promise.all([
      runCli(home, ['show', 'loto-1']),
      runCli(home, ['show', 'LOTO-9']),
      runCli(home, ['add', 'No app here']),
      runCli(home, ['log', 'LOTO-1', 'progres', 'x']),
    ]);
    expect(shown.stdout).toContain('# Title\nbody');

    expect(missing).toEqual({ code: 1, stdout: '', stderr: 'docket: Ticket LOTO-9 not found\n' });
    expect(noApp.code).toBe(1);
    expect(noApp.stderr).toStartWith('docket: No app is registered for');
    expect(badKind.stderr).toBe(
      'docket: Invalid kind "progres", expected one of: progress, problem, solution, decision\n',
    );
  }, 30_000);

  test('keeps tickets to the tags of their app, which only the app settings change', async () => {
    const store = storeWith({ key: 'stoic', name: 'STOIC', prefix: 'STOIC', tags: ['ingest', 'health'] });
    createTicket(store, { app: 'stoic', title: 'Alerts', tags: ['health'] }, USER);
    const run = (args: string[]) => runCli(store.home, args);

    const refused = await run(['edit', 'STOIC-1', '--tag', 'inconnu']);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('Unknown tag "inconnu" for stoic, its tags: ingest, health');

    expect((await run(['app', 'edit', 'stoic', '--rename-tag', 'health:alerts'])).code).toBe(0);
    const [apps, shown, badRename] = await Promise.all([
      run(['apps']),
      run(['show', 'STOIC-1']),
      run(['app', 'edit', 'stoic', '--rename-tag', 'nope:x']),
    ]);
    expect(apps.stdout).toContain('tags: ingest, alerts');
    expect(shown.stdout).toContain('tags: alerts (app tags: ingest, alerts)');
    expect(badRename.stderr).toContain(
      'Invalid --rename-tag "nope:x": expected <tag>:<new name>, tags: ingest, alerts',
    );
  });

  // `add -h` prints the help and creates nothing: the next ticket is LOTO-2.
  test('treats only real flags as help, and values after -- as positionals', async () => {
    const { home } = storeWith(LOTO);
    expect((await runCli(home, ['add', 'loto', 'Help body', '--body', '-h'])).stdout).toStartWith('Created LOTO-1');
    const [shown, help, bogus] = await Promise.all([
      runCli(home, ['show', 'loto-1']),
      runCli(home, ['add', 'loto', '-h']),
      runCli(home, ['list', '--bogus']),
    ]);
    expect(shown.stdout).toContain('\n-h\n');
    expect(help.stdout).toStartWith('  docket add [app]');
    expect(bogus.stderr).toBe('docket: Unknown option "--bogus"\n');
    expect((await runCli(home, ['add', 'loto', '--', '-5% load time'])).stdout).toStartWith('Created LOTO-2');
  }, 30_000);

  test('marks private apps in the app list and edits the flag', async () => {
    const { home } = storeWith({ key: 'stoic', name: 'STOIC', prefix: 'STOIC' });
    await runCli(home, ['app', 'add', 'loto', '--name', 'Loto', '--prefix', 'LOTO', '--private']);
    const [apps, both] = await Promise.all([
      runCli(home, ['apps']),
      runCli(home, ['app', 'edit', 'loto', '--private', '--public']),
    ]);
    expect(apps.stdout).toBe(
      [
        'loto   LOTO   Loto (no open ticket)  private  no path',
        'stoic  STOIC  STOIC (no open ticket)  no path',
        '',
      ].join('\n'),
    );
    expect(both.stderr).toBe('docket: Use either --private or --public, not both\n');

    await runCli(home, ['app', 'edit', 'loto', '--public']);
    expect((await runCli(home, ['apps'])).stdout).not.toContain('private');
  }, 30_000);

  test('renames an app and its tickets, which answer to their former id', async () => {
    const store = storeWith({ key: 'pitch', name: 'STOIC Pitch', prefix: 'STOIC' });
    createTicket(store, { app: 'pitch', title: 'Deck' }, USER);
    expect((await runCli(store.home, ['app', 'edit', 'pitch', '--key', 'stpi', '--prefix', 'stpi'])).stdout).toBe(
      'Updated app stpi, tickets are now STPI-1, STPI-2...\n',
    );
    const [shown, listed] = await Promise.all([
      runCli(store.home, ['show', 'STOIC-1']),
      runCli(store.home, ['list', 'stpi']),
    ]);
    expect(shown.stdout).toContain('STPI-1 [feature');
    expect(listed.stdout).toContain('STPI-1');
  }, 30_000);

  test('splits a link from its label on the last "::" and validates PR URLs', async () => {
    const store = storeWith(LOTO);
    createTicket(store, { app: 'loto', title: 'Links' }, USER);
    const [linked, badPr] = await Promise.all([
      runCli(store.home, [
        'log',
        'LOTO-1',
        'progress',
        'Dev server up',
        '--link',
        'http://[::1]:5173/::Dev server',
        '--link',
        'http://[::1]:5173/',
      ]),
      runCli(store.home, ['pr', 'javascript:alert(1)', 'LOTO-1']),
    ]);
    expect(linked.stderr).toBe('');
    const detail: TicketDetail = JSON.parse((await runCli(store.home, ['show', 'LOTO-1', '--json'])).stdout);
    expect(detail.events.at(-1)?.artifacts.map((artifact) => [artifact.url, artifact.name])).toEqual([
      ['http://[::1]:5173/', 'Dev server'],
      ['http://[::1]:5173/', 'http://[::1]:5173/'],
    ]);
    expect(badPr.stderr).toBe(
      'docket: Invalid PR URL "javascript:alert(1)": expected https://github.com/<owner>/<repo>/pull/<number>\n',
    );
  }, 30_000);

  test('pins artifacts of a ticket by their name, the latest of that name', async () => {
    const home = tempDir();
    const report = join(home, 'report.html');
    writeFileSync(report, '<h1>v1</h1>');
    await runCli(home, ['app', 'add', 'stoic', '--name', 'STOIC', '--prefix', 'STOIC']);
    await runCli(home, ['add', 'stoic', 'Benchmark']);
    await runCli(home, ['log', 'STOIC-1', 'progress', 'First', '--attach', report]);
    writeFileSync(report, '<h1>v2</h1>');
    await runCli(home, ['log', 'STOIC-1', 'progress', 'Second', '--attach', report]);

    const pinned = await runCli(home, ['pin', 'stoic-1', 'report.html']);
    const copy = join(home, 'pins', 'stoic', 'report.html');
    expect(pinned.stdout).toBe(`Pinned report.html to STOIC → ${copy}\n`);
    expect(readFileSync(copy, 'utf8')).toBe('<h1>v2</h1>');

    const unknown = await runCli(home, ['pin', 'STOIC-1', 'nope.html']);
    expect(unknown.code).toBe(1);
    expect(unknown.stderr).toContain('STOIC-1 has no artifact named "nope.html": report.html');
  });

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

  test('setup installs the skill, brings it up to date and leaves a linked one alone', async () => {
    const home = tempDir();
    const skill = join(home, 'skills/docket/SKILL.md');
    const docketSkill = readFileSync(join(import.meta.dir, '../skill/SKILL.md'), 'utf8');

    expect((await runCli(home, ['setup'])).stdout).toStartWith('Skill installed: ');
    expect(readFileSync(skill, 'utf8')).toBe(docketSkill);
    expect((await runCli(home, ['setup'])).stdout).toContain('is up to date');
    writeFileSync(skill, 'an older skill');
    expect((await runCli(home, ['setup'])).stdout).toStartWith('Skill updated: ');
    expect(readFileSync(skill, 'utf8')).toBe(docketSkill);

    const linked = tempDir();
    mkdirSync(join(linked, 'skills'));
    symlinkSync(tempDir(), join(linked, 'skills/docket'));
    expect((await runCli(linked, ['setup'])).stdout).toContain('is a link, left as it is');
    expect(existsSync(join(linked, 'skills/docket/SKILL.md'))).toBe(false);
  });

  test('--version says Docket runs from its sources', async () => {
    expect((await runCli(tempDir(), ['--version'])).stdout).toMatch(/^docket \d+\.\d+\.\d+ \(from sources\)\n$/);
  });
});

const LOTO: NewApp = { key: 'loto', name: 'Loto', prefix: 'LOTO' };

// A fresh data dir holding one app, as `docket app add` leaves it.
function storeWith(app: NewApp): Store {
  const store = openStore(tempDir());
  createApp(store, app);
  return store;
}
