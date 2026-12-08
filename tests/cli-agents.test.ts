import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../src/core/apps';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { openStore, type Store } from '../src/core/db';
import { createTicket, setStatus } from '../src/core/tickets';
import type { TicketDetail } from '../src/core/types';
import { agent, NO_LIVE, runCli, tempDir } from './helpers';

// What an agent sees when it drives stripbay with only the skill and `stripbay help`.

describe.concurrent('CLI guidance for agents', () => {
  test('next says exactly what is missing and what is not ready', async () => {
    const store = luckStore();
    createTicket(store, { app: 'luck', title: 'A feature' }, USER);
    createTicket(store, { app: 'luck', title: 'A bug', type: 'bug' }, USER);
    createTicket(store, { app: 'luck', title: 'Another bug', type: 'bug' }, USER);
    setStatus(store, 'LUCK-2', 'blocked', USER);
    setStatus(store, 'LUCK-3', 'review', USER);
    const [claimed, empty, json] = await Promise.all([
      runCli(store.home, ['next', 'luck', '-t', 'bug', '--claim']),
      runCli(store.home, ['next', 'storm']),
      runCli(store.home, ['next', 'luck', '-t', 'bug', '--json']),
    ]);
    expect(claimed.stdout).toBe(
      'No todo bug in luck. Not ready: LUCK-2 (blocked, waiting for the user), LUCK-3 (review).\n',
    );
    expect(empty.stdout).toBe('No todo ticket in storm.\n');
    expect(json.stdout).toBe('null\n');
  }, 30_000);

  test('a ticket held by another running session only takes comments from other sessions', async () => {
    const store = luckStore();
    const home = store.home;
    createTicket(store, { app: 'luck', title: 'Held' }, USER);
    liveSession(home, 'holder');
    claimTicket(store, 'LUCK-1', agent('holder'), NO_LIVE);
    const other = (args: string[]) => runCli(home, args, { sessionId: 'other' });

    const [claim, ...refused] = await Promise.all([
      other(['claim', 'LUCK-1']),
      other(['log', 'LUCK-1', 'progress', 'Mine now']),
      other(['ask', 'LUCK-1', 'Really?']),
      other(['done', 'LUCK-1', 'Finished']),
      other(['status', 'LUCK-1', 'review']),
    ]);
    expect(claim.stderr).toBe(
      'stripbay: LUCK-1 is held by the running session holder: take another ticket; --force only if the user asked you to take this one over\n',
    );
    const held =
      'stripbay: LUCK-1 is held by the running session holder: leave it a note with stripbay comment; stripbay claim --force only if the user asked you to take it over\n';
    for (const result of refused) expect(result).toMatchObject({ code: 1, stderr: held });

    const [comment, holderLog, ownerLog] = await Promise.all([
      other(['comment', 'LUCK-1', 'FYI']),
      runCli(home, ['log', 'LUCK-1', 'progress', 'Still mine'], { sessionId: 'holder' }),
      runCli(home, ['log', 'LUCK-1', 'progress', 'Owner note']),
    ]);
    expect(comment.code).toBe(0);
    expect(holderLog.code).toBe(0);
    expect(ownerLog.code).toBe(0);
    await other(['claim', 'LUCK-1', '--force', '--timeout', '0.01']);
    expect((await other(['done', 'LUCK-1', 'Taken over'])).code).toBe(0);
  }, 30_000);

  test('comment --wake writes nothing when it would wake nobody, or the session itself', async () => {
    const store = luckStore();
    const home = store.home;
    createTicket(store, { app: 'luck', title: 'Handed over' }, USER);
    const [none, owner] = await Promise.all([
      runCli(home, ['comment', 'LUCK-1', 'Rebase', '--wake'], { sessionId: 'peer' }),
      runCli(home, ['comment', 'LUCK-1', 'Rebase', '--wake']),
    ]);
    expect(none).toMatchObject({
      code: 1,
      stderr: 'stripbay: LUCK-1 has no agent to wake: no session worked on it yet\n',
    });
    expect(owner.stderr).toBe('stripbay: --wake is for sessions: the owner wakes an agent from the web UI\n');

    setStatus(store, 'LUCK-1', 'review', agent('worker'));
    const self = await runCli(home, ['comment', 'LUCK-1', 'Rebase', '--wake'], { sessionId: 'worker' });
    expect(self.stderr).toBe('stripbay: You are the agent of LUCK-1: a session cannot wake itself\n');
    const down = await runCli(home, ['comment', 'LUCK-1', 'Rebase', '--wake'], {
      sessionId: 'peer',
      env: { STRIPBAY_PORT: '9' },
    });
    expect(down.stderr).toBe('stripbay: The Stripbay server, which resumes agents, does not answer on 9\n');
    const detail: TicketDetail = JSON.parse((await runCli(home, ['show', 'LUCK-1', '--json'])).stdout);
    expect(detail.events.filter((event) => event.kind === 'comment')).toEqual([]);
  }, 30_000);

  test('done --body - reads stdin and says there is no pull request, edit names the fields as flags', async () => {
    const store = luckStore();
    createTicket(store, { app: 'luck', title: 'No code' }, USER);
    const done = await runCli(store.home, ['done', 'LUCK-1', 'Shipped', '--body', '-'], { stdin: '- tested' });
    expect(done.stdout).toMatch(
      /^LUCK-1 handed over for review \(e\d+\) \S+\nNo pull request: this folder is in no git repository\.\n$/,
    );
    const detail: TicketDetail = JSON.parse((await runCli(store.home, ['show', 'LUCK-1', '--json'])).stdout);
    expect(detail).toMatchObject({ status: 'review', prs: [] });
    expect(detail.events.find((event) => event.kind === 'summary')?.body).toBe('- tested');
    expect((await runCli(store.home, ['edit', 'LUCK-1', '--branch', 'fix/pr', '--title', 'PR'])).stdout).toBe(
      'Updated LUCK-1: title, branch\n',
    );
  }, 30_000);

  test('pr links one pull request to several tickets, show lists it, --remove unlinks it', async () => {
    const store = luckStore();
    const home = store.home;
    createTicket(store, { app: 'luck', title: 'First' }, USER);
    createTicket(store, { app: 'luck', title: 'Second' }, USER);
    const url = 'https://github.com/x/luck/pull/7';
    expect((await runCli(home, ['pr', url, 'luck-1', 'LUCK-2'], { sessionId: 's1' })).stdout).toBe(
      'Linked PR #7 to LUCK-1, LUCK-2\n',
    );
    expect((await runCli(home, ['show', 'LUCK-1'])).stdout).toContain(`pr: #7 unknown · shared with LUCK-2 · ${url}\n`);
    expect((await runCli(home, ['pr', url, 'LUCK-2', '--remove'])).stdout).toBe('Unlinked PR #7 from LUCK-2\n');
    const [shown, removedAgain, swapped] = await Promise.all([
      runCli(home, ['show', 'LUCK-1']),
      runCli(home, ['pr', url, 'LUCK-2', '--remove']),
      runCli(home, ['pr', 'LUCK-1', url]),
    ]);
    expect(shown.stdout).toContain(`pr: #7 unknown · ${url}\n`);
    expect(removedAgain.stderr).toBe(`stripbay: LUCK-2 is not linked to ${url}\n`);
    expect(swapped.stderr).toStartWith('stripbay: Invalid PR URL "LUCK-1"');
  }, 30_000);

  test('a value starting with "-" gets a working command, extra arguments say why', async () => {
    const { home } = luckStore();
    const [early, late, fixed] = await Promise.all([
      runCli(home, ['add', 'luck', '-50% load time', '-t', 'chore']),
      runCli(home, ['add', 'luck', '--', '-50% load time', '-t', 'chore']),
      runCli(home, ['add', 'luck', '-t', 'chore', '--', '-50% load time']),
    ]);
    expect(early.stderr).toBe(
      'stripbay: Unknown option "-50% load time". A value starting with "-" goes last, after --: ' +
        'stripbay add luck -t chore -- "-50% load time"\n',
    );
    expect(late.stderr).toStartWith(
      'stripbay: Too many arguments: -t chore (options after -- are read as plain values: put them before --). Usage:',
    );
    expect(fixed.code).toBe(0);
  }, 30_000);

  test('unknown apps and malformed ids point at what exists', async () => {
    const { home } = luckStore();
    const [unknown, outside, malformed] = await Promise.all([
      runCli(home, ['list', 'lotto']),
      runCli(home, ['add', 'No app here']),
      runCli(home, ['show', 'STORM12']),
    ]);
    expect(unknown.stderr).toBe('stripbay: Unknown app "lotto", apps: luck, storm\n');
    expect(outside.stderr).toBe(
      `stripbay: No app is registered for ${realpathSync(home)}: pass the app key, apps: luck, storm\n`,
    );
    expect(malformed.stderr).toBe('stripbay: "STORM12" is not a ticket id, ids look like STORM-12\n');
  }, 30_000);
});

// A fresh data dir with two apps and no ticket.
function luckStore(): Store {
  const store = openStore(tempDir());
  createApp(store, { key: 'luck', name: 'Luck', prefix: 'LUCK' });
  createApp(store, { key: 'storm', name: 'STORM', prefix: 'STORM' });
  return store;
}

// runCli points CLAUDE_CONFIG_DIR at the home: a session file there makes the session live.
function liveSession(home: string, sessionId: string): void {
  mkdirSync(join(home, 'sessions'), { recursive: true });
  const file = { pid: process.pid, sessionId, cwd: home, status: 'busy', updatedAt: Date.now() };
  writeFileSync(join(home, 'sessions', `${process.pid}.json`), JSON.stringify(file));
}
