import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TicketDetail } from '../src/core/types';
import { runCli, tempDir } from './helpers';

// What an agent sees when it drives docket with only the skill and `docket help`.

async function lotoHome(): Promise<string> {
  const home = tempDir();
  await runCli(home, ['app', 'add', 'loto', '--name', 'Loto', '--prefix', 'LOTO']);
  await runCli(home, ['app', 'add', 'stoic', '--name', 'STOIC', '--prefix', 'STOIC']);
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
    const home = await lotoHome();
    await runCli(home, ['add', 'loto', 'A feature']);
    await runCli(home, ['add', 'loto', 'A bug', '-t', 'bug']);
    await runCli(home, ['add', 'loto', 'Another bug', '-t', 'bug']);
    await runCli(home, ['status', 'LOTO-2', 'blocked']);
    await runCli(home, ['status', 'LOTO-3', 'review']);
    expect((await runCli(home, ['next', 'loto', '-t', 'bug', '--claim'])).stdout).toBe(
      'No todo bug in loto. Not ready: LOTO-2 (blocked, waiting for the user), LOTO-3 (review).\n',
    );
    expect((await runCli(home, ['next', 'stoic'])).stdout).toBe('No todo ticket in stoic.\n');
    expect((await runCli(home, ['next', 'loto', '-t', 'bug', '--json'])).stdout).toBe('null\n');
  }, 30_000);

  test('a ticket held by another running session only takes comments from other sessions', async () => {
    const home = await lotoHome();
    await runCli(home, ['add', 'loto', 'Held']);
    liveSession(home, 'holder');
    await runCli(home, ['claim', 'LOTO-1'], { sessionId: 'holder' });

    const claim = await runCli(home, ['claim', 'LOTO-1'], { sessionId: 'other' });
    expect(claim.stderr).toBe(
      'docket: LOTO-1 is held by the running session holder: take another ticket; --force only if the user asked you to take this one over\n',
    );
    const held =
      'docket: LOTO-1 is held by the running session holder: leave it a note with docket comment; --force only if the user asked you to take it over\n';
    for (const args of [
      ['log', 'LOTO-1', 'progress', 'Mine now'],
      ['ask', 'LOTO-1', 'Really?'],
      ['done', 'LOTO-1', 'Finished'],
      ['status', 'LOTO-1', 'review'],
    ]) {
      expect(await runCli(home, args, { sessionId: 'other' })).toMatchObject({ code: 1, stderr: held });
    }
    expect((await runCli(home, ['comment', 'LOTO-1', 'FYI'], { sessionId: 'other' })).code).toBe(0);
    expect((await runCli(home, ['log', 'LOTO-1', 'progress', 'Still mine'], { sessionId: 'holder' })).code).toBe(0);
    expect((await runCli(home, ['log', 'LOTO-1', 'progress', 'Owner note'])).code).toBe(0);
    expect((await runCli(home, ['done', 'LOTO-1', 'Taken over', '--force'], { sessionId: 'other' })).code).toBe(0);
  }, 30_000);

  test('done records the PR, --body - reads stdin, edit names the fields as flags', async () => {
    const home = await lotoHome();
    await runCli(home, ['add', 'loto', 'With a PR']);
    const pr = 'https://github.com/x/loto/pull/7';
    const done = await runCli(home, ['done', 'LOTO-1', 'Shipped', '--pr', pr, '--body', '-'], { stdin: '- tested' });
    expect(done.code).toBe(0);
    const detail: TicketDetail = JSON.parse((await runCli(home, ['show', 'LOTO-1', '--json'])).stdout);
    expect(detail).toMatchObject({ prUrl: pr, status: 'review' });
    expect(detail.events.find((event) => event.kind === 'summary')?.body).toBe('- tested');
    expect((await runCli(home, ['done', 'LOTO-1', 'Again', '--pr', 'nope'])).stderr).toBe(
      'docket: Invalid PR URL "nope": expected an http(s) URL\n',
    );
    const after: TicketDetail = JSON.parse((await runCli(home, ['show', 'LOTO-1', '--json'])).stdout);
    expect(after.events.filter((event) => event.kind === 'summary')).toHaveLength(1);
    expect((await runCli(home, ['edit', 'LOTO-1', '--pr', pr, '--title', 'PR'])).stdout).toBe(
      'Updated LOTO-1: title, pr\n',
    );
  }, 30_000);

  test('a value starting with "-" gets a working command, extra arguments say why', async () => {
    const home = await lotoHome();
    expect((await runCli(home, ['add', 'loto', '-50% load time', '-t', 'chore'])).stderr).toBe(
      'docket: Unknown option "-50% load time". A value starting with "-" goes last, after --: ' +
        'docket add loto -t chore -- "-50% load time"\n',
    );
    const late = await runCli(home, ['add', 'loto', '--', '-50% load time', '-t', 'chore']);
    expect(late.stderr).toStartWith(
      'docket: Too many arguments: -t chore (options after -- are read as plain values: put them before --). Usage:',
    );
    expect((await runCli(home, ['add', 'loto', '-t', 'chore', '--', '-50% load time'])).code).toBe(0);
  }, 30_000);

  test('unknown apps and malformed ids point at what exists', async () => {
    const home = await lotoHome();
    expect((await runCli(home, ['list', 'lotto'])).stderr).toBe('docket: Unknown app "lotto", apps: loto, stoic\n');
    const outside = await runCli(home, ['add', 'No app here']);
    expect(outside.stderr).toBe(
      `docket: No app is registered for ${realpathSync(home)}: pass the app key, apps: loto, stoic\n`,
    );
    expect((await runCli(home, ['show', 'STOIC12'])).stderr).toBe(
      'docket: "STOIC12" is not a ticket id, ids look like STOIC-12\n',
    );
  }, 30_000);
});
