import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TicketDetail } from '../src/core/types';
import { runCli, tempDir } from './helpers';

// What an agent sees when it drives docket with only the skill and `docket help`.

async function luckHome(): Promise<string> {
  const home = tempDir();
  await runCli(home, ['app', 'add', 'luck', '--name', 'Luck', '--prefix', 'LUCK']);
  await runCli(home, ['app', 'add', 'storm', '--name', 'STORM', '--prefix', 'STORM']);
  return home;
}

// runCli points CLAUDE_CONFIG_DIR at the home: a session file there makes the session live.
function liveSession(home: string, sessionId: string): void {
  mkdirSync(join(home, 'sessions'), { recursive: true });
  const file = { pid: process.pid, sessionId, cwd: home, status: 'busy', updatedAt: Date.now() };
  writeFileSync(join(home, 'sessions', `${process.pid}.json`), JSON.stringify(file));
}

describe('CLI guidance for agents', () => {
  test('next says exactly what is missing and what is not ready', async () => {
    const home = await luckHome();
    await runCli(home, ['add', 'luck', 'A feature']);
    await runCli(home, ['add', 'luck', 'A bug', '-t', 'bug']);
    await runCli(home, ['add', 'luck', 'Another bug', '-t', 'bug']);
    await runCli(home, ['status', 'LUCK-2', 'blocked']);
    await runCli(home, ['status', 'LUCK-3', 'review']);
    expect((await runCli(home, ['next', 'luck', '-t', 'bug', '--claim'])).stdout).toBe(
      'No todo bug in luck. Not ready: LUCK-2 (blocked, waiting for the user), LUCK-3 (review).\n',
    );
    expect((await runCli(home, ['next', 'storm'])).stdout).toBe('No todo ticket in storm.\n');
    expect((await runCli(home, ['next', 'luck', '-t', 'bug', '--json'])).stdout).toBe('null\n');
  }, 30_000);

  test('a ticket held by another running session only takes comments from other sessions', async () => {
    const home = await luckHome();
    await runCli(home, ['add', 'luck', 'Held']);
    liveSession(home, 'holder');
    await runCli(home, ['claim', 'LUCK-1', '--timeout', '0.01'], { sessionId: 'holder' });

    const claim = await runCli(home, ['claim', 'LUCK-1'], { sessionId: 'other' });
    expect(claim.stderr).toBe(
      'docket: LUCK-1 is held by the running session holder: take another ticket; --force only if the user asked you to take this one over\n',
    );
    const held =
      'docket: LUCK-1 is held by the running session holder: leave it a note with docket comment; --force only if the user asked you to take it over\n';
    for (const args of [
      ['log', 'LUCK-1', 'progress', 'Mine now'],
      ['ask', 'LUCK-1', 'Really?'],
      ['done', 'LUCK-1', 'Finished'],
      ['status', 'LUCK-1', 'review'],
    ]) {
      expect(await runCli(home, args, { sessionId: 'other' })).toMatchObject({ code: 1, stderr: held });
    }
    expect((await runCli(home, ['comment', 'LUCK-1', 'FYI'], { sessionId: 'other' })).code).toBe(0);
    expect((await runCli(home, ['log', 'LUCK-1', 'progress', 'Still mine'], { sessionId: 'holder' })).code).toBe(0);
    expect((await runCli(home, ['log', 'LUCK-1', 'progress', 'Owner note'])).code).toBe(0);
    expect((await runCli(home, ['done', 'LUCK-1', 'Taken over', '--force'], { sessionId: 'other' })).code).toBe(0);
  }, 30_000);

  test('done --body - reads stdin and says there is no pull request, edit names the fields as flags', async () => {
    const home = await luckHome();
    await runCli(home, ['add', 'luck', 'No code']);
    const done = await runCli(home, ['done', 'LUCK-1', 'Shipped', '--body', '-'], { stdin: '- tested' });
    expect(done.stdout).toMatch(
      /^LUCK-1 handed over for review \(e\d+\) \S+\nNo pull request: this folder is in no git repository\.\n$/,
    );
    const detail: TicketDetail = JSON.parse((await runCli(home, ['show', 'LUCK-1', '--json'])).stdout);
    expect(detail).toMatchObject({ status: 'review', prs: [] });
    expect(detail.events.find((event) => event.kind === 'summary')?.body).toBe('- tested');
    expect((await runCli(home, ['edit', 'LUCK-1', '--branch', 'fix/pr', '--title', 'PR'])).stdout).toBe(
      'Updated LUCK-1: title, branch\n',
    );
  }, 30_000);

  test('pr links one pull request to several tickets, show lists it, --remove unlinks it', async () => {
    const home = await luckHome();
    await runCli(home, ['add', 'luck', 'First']);
    await runCli(home, ['add', 'luck', 'Second']);
    const url = 'https://github.com/x/luck/pull/7';
    expect((await runCli(home, ['pr', url, 'luck-1', 'LUCK-2'], { sessionId: 's1' })).stdout).toBe(
      'Linked PR #7 to LUCK-1, LUCK-2\n',
    );
    expect((await runCli(home, ['show', 'LUCK-1'])).stdout).toContain(`pr: #7 unknown · shared with LUCK-2 · ${url}\n`);
    expect((await runCli(home, ['pr', url, 'LUCK-2', '--remove'])).stdout).toBe('Unlinked PR #7 from LUCK-2\n');
    expect((await runCli(home, ['show', 'LUCK-1'])).stdout).toContain(`pr: #7 unknown · ${url}\n`);
    expect((await runCli(home, ['pr', url, 'LUCK-2', '--remove'])).stderr).toBe(
      `docket: LUCK-2 is not linked to ${url}\n`,
    );
    expect((await runCli(home, ['pr', 'LUCK-1', url])).stderr).toStartWith('docket: Invalid PR URL "LUCK-1"');
  }, 30_000);

  test('a value starting with "-" gets a working command, extra arguments say why', async () => {
    const home = await luckHome();
    expect((await runCli(home, ['add', 'luck', '-50% load time', '-t', 'chore'])).stderr).toBe(
      'docket: Unknown option "-50% load time". A value starting with "-" goes last, after --: ' +
        'docket add luck -t chore -- "-50% load time"\n',
    );
    const late = await runCli(home, ['add', 'luck', '--', '-50% load time', '-t', 'chore']);
    expect(late.stderr).toStartWith(
      'docket: Too many arguments: -t chore (options after -- are read as plain values: put them before --). Usage:',
    );
    expect((await runCli(home, ['add', 'luck', '-t', 'chore', '--', '-50% load time'])).code).toBe(0);
  }, 30_000);

  test('unknown apps and malformed ids point at what exists', async () => {
    const home = await luckHome();
    expect((await runCli(home, ['list', 'lotto'])).stderr).toBe('docket: Unknown app "lotto", apps: luck, storm\n');
    const outside = await runCli(home, ['add', 'No app here']);
    expect(outside.stderr).toBe(
      `docket: No app is registered for ${realpathSync(home)}: pass the app key, apps: luck, storm\n`,
    );
    expect((await runCli(home, ['show', 'STORM12'])).stderr).toBe(
      'docket: "STORM12" is not a ticket id, ids look like STORM-12\n',
    );
  }, 30_000);
});
