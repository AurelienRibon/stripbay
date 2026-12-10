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
    await run(['app', 'add', 'storm', '--name', 'STORM', '--prefix', 'STORM']);
    writeFileSync(join(home, '.env'), 'CLI_AGENT_MODEL=claude-sonnet-5-5\nCLI_AGENT_EFFORT=high\n');

    const added = await run([
      'add',
      'storm',
      'Check the T+1 decoding',
      '--start-at',
      '2099-11-30 18:00 America/New_York',
    ]);
    expect(added.stdout.split('\n')[1]).toBe(
      'Its agent starts 2099-12-01 00:00 Europe/Paris, Sonnet 5.5 at high effort',
    );
    expect((await run(['list', 'storm'])).stdout).toContain(
      'Check the T+1 decoding  starts 2099-12-01 00:00 Europe/Paris',
    );
    expect((await run(['show', 'STORM-1'])).stdout).toContain(
      'scheduled: 2099-12-01 00:00 Europe/Paris, Sonnet 5.5 at high effort (Stripbay launches it then',
    );
    expect((await run(['next', 'storm'])).stdout).toBe(
      'No todo ticket in storm. Not ready: STORM-1 (starts by itself 2099-12-01 00:00 Europe/Paris).\n',
    );

    const moved = await run(['edit', 'STORM-1', '--start-at', '2099-12-02 09:30']);
    expect(moved.stdout.split('\n')[1]).toBe(
      'Its agent starts 2099-12-02 09:30 Europe/Paris, Sonnet 5.5 at high effort',
    );
    const fable = await run(['edit', 'STORM-1', '--start-at', '2099-12-02 10:00', '--model', 'fable']);
    expect(fable.stdout.split('\n')[1]).toBe(
      'Its agent starts 2099-12-02 10:00 Europe/Paris, Fable 5.2 at high effort',
    );
    const kept = await run(['edit', 'STORM-1', '--start-at', '2099-12-03 10:00', '--effort', 'max']);
    expect(kept.stdout.split('\n')[1]).toBe('Its agent starts 2099-12-03 10:00 Europe/Paris, Fable 5.2 at max effort');
    const timeless =
      'stripbay: --model and --effort go with --start-at "<time>": to start the agent now, stripbay launch <id>\n';
    expect((await run(['edit', 'STORM-1', '--model', 'haiku'])).stderr).toBe(timeless);
    expect((await run(['edit', 'STORM-1', '--start-at', 'none', '--effort', 'low'])).stderr).toBe(timeless);
    expect((await run(['add', 'storm', 'Not scheduled', '--model', 'opus'])).stderr).toBe(timeless);
    expect(
      (await run(['edit', 'STORM-1', '--title', 'Renamed', '--start-at', '2099-12-04 10:00', '--model', 'gpt'])).stderr,
    ).toBe('stripbay: Invalid model "gpt", expected one of: haiku, sonnet, opus, fable\n');
    expect((await run(['show', 'STORM-1'])).stdout).toContain('Check the T+1 decoding');
    expect((await run(['edit', 'STORM-1', '--start-at', 'none'])).stdout).toContain(
      'STORM-1 starts no agent by itself anymore',
    );
    expect((await run(['add', 'storm', 'Too late', '--start-at', '2020-01-01 09:00'])).stderr).toBe(
      'stripbay: 2020-01-01 09:00 Europe/Paris is past\n',
    );
    expect((await run(['list', 'storm'])).stdout).not.toContain('Too late');
    expect((await run(['list', 'storm'])).stdout).not.toContain('Not scheduled');
  });

  test('launch checks the agent it asks for, and says when the server is not there to start it', async () => {
    const home = tempDir();
    const run = (args: string[]) => runCli(home, args, { env: { STRIPBAY_PORT: '9' } });
    await run(['app', 'add', 'storm', '--name', 'STORM', '--prefix', 'STORM']);
    await run(['add', 'storm', 'For an agent']);
    expect((await run(['launch', 'STORM-1', '--effort', 'huge'])).stderr).toBe(
      'stripbay: Invalid effort "huge", expected one of: low, medium, high, xhigh, max\n',
    );
    expect((await run(['launch', 'STORM-1', '--model', 'claude-haiku-5-5'])).stderr).toBe(
      'stripbay: The Stripbay server, which launches agents, does not answer on 9\n',
    );
    expect((await run(['launch', 'STORM-2'])).stderr).toBe('stripbay: Ticket STORM-2 not found\n');
  });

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

    expect(missing).toEqual({ code: 1, stdout: '', stderr: 'stripbay: Ticket LUCK-9 not found\n' });
    expect(noApp.code).toBe(1);
    expect(noApp.stderr).toStartWith('stripbay: No app is registered for');
    expect(badKind.stderr).toBe(
      'stripbay: Invalid kind "progres", expected one of: progress, problem, solution, decision\n',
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
    expect(help.stdout).toStartWith('  stripbay add [app]');
    expect(bogus.stderr).toBe('stripbay: Unknown option "--bogus"\n');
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
    expect(both.stderr).toBe('stripbay: Use either --private or --public, not both\n');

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
      'stripbay: Invalid PR URL "javascript:alert(1)": expected https://github.com/<owner>/<repo>/pull/<number>\n',
    );
  }, 30_000);

  test('pins artifacts of a ticket by their name, the latest of that name', async () => {
    const home = tempDir();
    const report = join(home, 'report.html');
    writeFileSync(report, '<h1>v1</h1>');
    await runCli(home, ['app', 'add', 'storm', '--name', 'STORM', '--prefix', 'STORM']);
    await runCli(home, ['add', 'storm', 'Benchmark']);
    await runCli(home, ['log', 'STORM-1', 'progress', 'First', '--attach', report]);
    writeFileSync(report, '<h1>v2</h1>');
    await runCli(home, ['log', 'STORM-1', 'progress', 'Second', '--attach', report]);

    const pinned = await runCli(home, ['pin', 'storm-1', 'report.html']);
    const copy = join(home, 'pins', 'storm', 'report.html');
    expect(pinned.stdout).toBe(`Pinned report.html to STORM → ${copy}\n`);
    expect(readFileSync(copy, 'utf8')).toBe('<h1>v2</h1>');

    const unknown = await runCli(home, ['pin', 'STORM-1', 'nope.html']);
    expect(unknown.code).toBe(1);
    expect(unknown.stderr).toContain('STORM-1 has no artifact named "nope.html": report.html');
  });

  test('prints the reference', async () => {
    const [help, claimHelp] = await Promise.all([runCli(tempDir(), ['help']), runCli(tempDir(), ['claim', '--help'])]);
    for (const command of [
      'next --claim',
      'stripbay log',
      'stripbay blocked',
      'stripbay request',
      'stripbay done',
      'stripbay open',
    ]) {
      expect(help.stdout).toContain(command);
    }
    expect(claimHelp.stdout).toContain('stripbay claim <id>... [--force]');
  });

  test('setup installs the skill, brings it up to date and leaves a linked one alone', async () => {
    const home = tempDir();
    const skill = join(home, 'skills/stripbay/SKILL.md');
    const stripbaySkill = readFileSync(join(import.meta.dir, '../skill/SKILL.md'), 'utf8');

    expect((await runCli(home, ['setup'])).stdout).toStartWith('Skill installed: ');
    expect(readFileSync(skill, 'utf8')).toBe(stripbaySkill);
    expect((await runCli(home, ['setup'])).stdout).toContain('is up to date');
    writeFileSync(skill, 'an older skill');
    expect((await runCli(home, ['setup'])).stdout).toStartWith('Skill updated: ');
    expect(readFileSync(skill, 'utf8')).toBe(stripbaySkill);

    const linked = tempDir();
    mkdirSync(join(linked, 'skills'));
    symlinkSync(tempDir(), join(linked, 'skills/stripbay'));
    expect((await runCli(linked, ['setup'])).stdout).toContain('is a link, left as it is');
    expect(existsSync(join(linked, 'skills/stripbay/SKILL.md'))).toBe(false);
  });

  test('--version says Stripbay runs from its sources', async () => {
    expect((await runCli(tempDir(), ['--version'])).stdout).toMatch(/^stripbay \d+\.\d+\.\d+ \(from sources\)\n$/);
  });
});

const LUCK: NewApp = { key: 'luck', name: 'Luck', prefix: 'LUCK' };

// A fresh data dir holding one app, as `stripbay app add` leaves it.
function storeWith(app: NewApp): Store {
  const store = openStore(tempDir());
  createApp(store, app);
  return store;
}
