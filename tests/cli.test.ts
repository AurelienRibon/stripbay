import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TicketDetail } from '../src/core/types';
import { runCli, tempDir } from './helpers';

describe('CLI', () => {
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
    await run(['add', 'Save charts']);

    const claimed = await run(['next', '--claim'], 'session-1');
    expect(claimed.stdout.split('\n')[0]).toBe('STOIC-1 [bug · high · doing] Fix chart glitch');

    writeFileSync(join(repo, 'src', 'shot.png'), 'png');
    const logged = await run(['log', 'stoic-1', 'progress', 'Reproduced', '--attach', 'shot.png::before'], 'session-1');
    expect(logged.stdout).toMatch(/^Logged progress e\d+ on STOIC-1, 1 artifact\n$/);

    const list = await run(['list']);
    expect(list.stdout).toBe(
      [
        'STOIC-1  bug      high    doing    Fix chart glitch  (1 event, 1 artifact)',
        'STOIC-2  feature  normal  todo     Save charts',
        '',
      ].join('\n'),
    );

    const shown = (await run(['show', 'STOIC-1'])).stdout;
    expect(shown).toContain('app: stoic · branch: - · tags: ui (app tags: ui)');
    expect(shown).toContain('progress (agent) Reproduced');
    expect(shown).toContain(`artifact: shot.png (image) "before" → ${join(home, 'artifacts', 'STOIC-1')}/`);

    const reviewed = await run(['review', 'STOIC-1', 'Fixed', '--body', '- debounced\n- tested'], 'session-1');
    expect(reviewed.stdout).toMatch(
      /^STOIC-1 handed over for review \(e\d+\) http:\/\/localhost:7878\/t\/STOIC-1\nNo pull request: /,
    );

    const detail: TicketDetail = JSON.parse((await run(['show', 'STOIC-1', '--json'])).stdout);
    expect(detail.sessions[0]?.sessionId).toBe('session-1');
    expect(detail.events.at(-2)).toMatchObject({ kind: 'summary', body: '- debounced\n- tested' });
    expect(detail.status).toBe('review');
  }, 30_000);

  test('reads the body from stdin and reports errors on one line with exit code 1', async () => {
    const home = tempDir();
    await runCli(home, ['app', 'add', 'loto', '--name', 'Loto', '--prefix', 'LOTO']);
    await runCli(home, ['add', 'loto', 'From stdin', '--body-file', '-'], { stdin: '# Title\nbody' });
    expect((await runCli(home, ['show', 'loto-1'])).stdout).toContain('# Title\nbody');

    const missing = await runCli(home, ['show', 'LOTO-9']);
    expect(missing).toEqual({ code: 1, stdout: '', stderr: 'docket: Ticket LOTO-9 not found\n' });
    const noApp = await runCli(home, ['add', 'No app here']);
    expect(noApp.code).toBe(1);
    expect(noApp.stderr).toStartWith('docket: No app is registered for');
    const badKind = await runCli(home, ['log', 'LOTO-1', 'progres', 'x']);
    expect(badKind.stderr).toBe(
      'docket: Invalid kind "progres", expected one of: progress, problem, solution, decision\n',
    );
  }, 30_000);

  test('keeps tickets to the tags of their app, which only the app settings change', async () => {
    const home = tempDir();
    const run = (args: string[]) => runCli(home, args);
    await run(['app', 'add', 'stoic', '--name', 'STOIC', '--prefix', 'STOIC', '--tag', 'ingest', '--tag', 'health']);
    await run(['add', 'stoic', 'Alerts', '--tag', 'health']);

    const refused = await run(['edit', 'STOIC-1', '--tag', 'inconnu']);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('Unknown tag "inconnu" for stoic, its tags: ingest, health');

    expect((await run(['app', 'edit', 'stoic', '--rename-tag', 'health:alerts'])).code).toBe(0);
    expect((await run(['apps'])).stdout).toContain('tags: ingest, alerts');
    expect((await run(['show', 'STOIC-1'])).stdout).toContain('tags: alerts (app tags: ingest, alerts)');
    expect((await run(['app', 'edit', 'stoic', '--rename-tag', 'nope:x'])).stderr).toContain(
      'Invalid --rename-tag "nope:x": expected <tag>:<new name>, tags: ingest, alerts',
    );
  });

  test('treats only real flags as help, and values after -- as positionals', async () => {
    const home = tempDir();
    await runCli(home, ['app', 'add', 'loto', '--name', 'Loto', '--prefix', 'LOTO']);
    expect((await runCli(home, ['add', 'loto', 'Help body', '--body', '-h'])).stdout).toStartWith('Created LOTO-1');
    expect((await runCli(home, ['show', 'loto-1'])).stdout).toContain('\n-h\n');
    expect((await runCli(home, ['add', 'loto', '-h'])).stdout).toStartWith('  docket add [app]');
    expect((await runCli(home, ['add', 'loto', '--', '-5% load time'])).stdout).toStartWith('Created LOTO-2');
    expect((await runCli(home, ['list', '--bogus'])).stderr).toBe('docket: Unknown option "--bogus"\n');
  }, 30_000);

  test('marks private apps in the app list and edits the flag', async () => {
    const home = tempDir();
    await runCli(home, ['app', 'add', 'loto', '--name', 'Loto', '--prefix', 'LOTO', '--private']);
    await runCli(home, ['app', 'add', 'stoic', '--name', 'STOIC', '--prefix', 'STOIC']);
    expect((await runCli(home, ['apps'])).stdout).toBe(
      [
        'loto   LOTO   Loto (no open ticket)  private  no path',
        'stoic  STOIC  STOIC (no open ticket)  no path',
        '',
      ].join('\n'),
    );
    await runCli(home, ['app', 'edit', 'loto', '--public']);
    expect((await runCli(home, ['apps'])).stdout).not.toContain('private');
    expect((await runCli(home, ['app', 'edit', 'loto', '--private', '--public'])).stderr).toBe(
      'docket: Use either --private or --public, not both\n',
    );
  }, 30_000);

  test('renames an app and its tickets, which answer to their former id', async () => {
    const home = tempDir();
    await runCli(home, ['app', 'add', 'pitch', '--name', 'STOIC Pitch', '--prefix', 'STOIC']);
    await runCli(home, ['add', 'pitch', 'Deck']);
    expect((await runCli(home, ['app', 'edit', 'pitch', '--key', 'stpi', '--prefix', 'stpi'])).stdout).toBe(
      'Updated app stpi, tickets are now STPI-1, STPI-2...\n',
    );
    expect((await runCli(home, ['show', 'STOIC-1'])).stdout).toContain('STPI-1 [feature');
    expect((await runCli(home, ['list', 'stpi'])).stdout).toContain('STPI-1');
  }, 30_000);

  test('splits a link from its label on the last "::" and validates PR URLs', async () => {
    const home = tempDir();
    await runCli(home, ['app', 'add', 'loto', '--name', 'Loto', '--prefix', 'LOTO']);
    await runCli(home, ['add', 'loto', 'Links']);
    const linked = await runCli(home, [
      'log',
      'LOTO-1',
      'progress',
      'Dev server up',
      '--link',
      'http://[::1]:5173/::Dev server',
      '--link',
      'http://[::1]:5173/',
    ]);
    expect(linked.stderr).toBe('');
    const detail: TicketDetail = JSON.parse((await runCli(home, ['show', 'LOTO-1', '--json'])).stdout);
    expect(detail.events.at(-1)?.artifacts.map((artifact) => [artifact.url, artifact.name])).toEqual([
      ['http://[::1]:5173/', 'Dev server'],
      ['http://[::1]:5173/', 'http://[::1]:5173/'],
    ]);
    expect((await runCli(home, ['pr', 'javascript:alert(1)', 'LOTO-1'])).stderr).toBe(
      'docket: Invalid PR URL "javascript:alert(1)": expected https://github.com/<owner>/<repo>/pull/<number>\n',
    );
  }, 30_000);

  test('prints the reference', async () => {
    const help = await runCli(tempDir(), ['help']);
    for (const command of [
      'next --claim',
      'docket log',
      'docket blocked',
      'docket request',
      'docket review',
      'docket open',
    ]) {
      expect(help.stdout).toContain(command);
    }
    expect((await runCli(tempDir(), ['claim', '--help'])).stdout).toContain('docket claim <id>... [--force]');
  });
});
