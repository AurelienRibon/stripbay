import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { claudeLoginReader } from '../src/claude/login';
import { openToLogIn } from '../src/core/claude-login';
import { USER } from '../src/core/context';
import type { Store } from '../src/core/db';
import { listJournal } from '../src/core/stripbay-journal';
import type { TerminalHost } from '../src/core/terminal';
import { createTicket, getTicket, getTicketDetail, listTickets } from '../src/core/tickets';
import type { AgentLaunch, ClaudeLogin } from '../src/core/types';
import type { ChangeHub } from '../src/server/changes';
import { claudeLoginState, watchClaudeLogin } from '../src/server/claude-login';
import { startServer, type RunningServer } from '../src/server/main';
import { agent, fakeLauncher, linkScript, NO_LIVE, tempDir, testStore, until } from './helpers';

const HOUR_MS = 3600_000;
const SONNET: AgentLaunch = { model: 'sonnet', effort: 'high' };

const saved = process.env.STRIPBAY_CLAUDE;
afterAll(() => {
  if (saved === undefined) delete process.env.STRIPBAY_CLAUDE;
  else process.env.STRIPBAY_CLAUDE = saved;
});

describe('reading the login of Claude Code', () => {
  test('in: until its end, or without one', async () => {
    const dir = fakeClaude({ loggedIn: true, loginExpiresAt: inMs(HOUR_MS) });
    expect(await claudeLoginReader()()).toBe('in');
    expect(readFileSync(join(dir, 'args'), 'utf8').trim()).toBe('auth status --json');
    fakeClaude({ loggedIn: true, authMethod: 'api_key_helper', loginExpiresAt: null });
    expect(await claudeLoginReader()()).toBe('in');
    fakeClaude({ loggedIn: true });
    expect(await claudeLoginReader()()).toBe('in');
  });

  test('out: past its end, which Claude Code still calls logged in, or without a login', async () => {
    fakeClaude({ loggedIn: true, loginExpiresAt: inMs(-HOUR_MS) });
    expect(await claudeLoginReader()()).toBe('out');
    fakeClaude({ loggedIn: false, loginExpiresAt: null }, 1);
    expect(await claudeLoginReader()()).toBe('out');
  });

  test("fails with Claude Code's own words when it does not tell", async () => {
    fakeClaude("error: unknown command 'auth'", 1);
    expect(claudeLoginReader()()).rejects.toThrow("unknown command 'auth'");
  });
});

test('logging in opens the chosen terminal on the login of Claude Code', async () => {
  delete process.env.STRIPBAY_CLAUDE;
  const store = testStore();
  const opened: string[][] = [];
  const host: TerminalHost = {
    installed: () => ['terminal'],
    open: async (_app, cwd, command) => void opened.push([cwd, command]),
  };
  expect(await openToLogIn(store, host)).toBe('terminal');
  expect(opened).toEqual([[homedir(), 'claude auth login']]);
  expect(openToLogIn(store, null)).rejects.toThrow('run claude auth login');
});

test('the watch tells the pages and the journal when the login goes and comes back, not in between', async () => {
  const store = testStore();
  const readings: (ClaudeLogin | Error)[] = ['in', 'out', 'out', new Error('Claude Code did not answer'), 'in'];
  let notified = 0;
  const changes: ChangeHub = { notify: () => notified++, subscribe: () => () => {}, stop: () => {} };
  const read = async () => {
    const next = readings.shift() ?? 'in';
    if (next instanceof Error) throw next;
    return next;
  };
  const watch = watchClaudeLogin(store, read, changes, () => {}, { everyMs: 60_000, outEveryMs: 60_000 });
  try {
    expect(watch.latest()).toBeNull();
    await until(() => watch.latest() === 'in');
    expect(notified).toBe(0);
    expect([await watch.check(), await watch.check(), await watch.check()]).toEqual(['out', 'out', 'out']);
    expect(notified).toBe(1);
    expect(await watch.check()).toBe('in');
    expect(notified).toBe(2);
    expect(
      listJournal(store, { limit: 10 })
        .map((entry) => entry.title)
        .reverse(),
    ).toEqual([
      'Claude Code is logged out: what needs it waits',
      'Could not read the login of Claude Code',
      'Claude Code is logged in again',
    ]);
  } finally {
    watch.stop();
  }
  expect([claudeLoginState(null), claudeLoginState('in'), claudeLoginState('out')]).toEqual([
    '',
    'logged in',
    'logged out',
  ]);
});

describe('logged out', () => {
  let server: RunningServer;
  afterEach(() => server.stop());

  test('what the owner asks of Claude is refused, and nothing of it is written', async () => {
    const store = testStore();
    const launcher = fakeLauncher();
    const { id } = createTicket(store, { app: 'storm', title: 'Chart flickers' }, USER);
    server = startServer({ store, port: 0, launcher, claudeLogin: async () => 'out' });
    expect(await (await fetch(`${server.url}/api/claude-login`)).json()).toBe('out');
    const entry = { kind: 'comment', title: 'Look at the axis too' };
    const refused = [
      await post('/api/tickets', { app: 'storm', title: 'Another one' }),
      await post(`/api/tickets/${id}/events`, entry),
      await post(`/api/tickets/${id}/agent`, SONNET),
    ];
    for (const response of refused) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: 'Claude Code is logged out: log in first, then try again' });
    }
    expect(listTickets(store, {}, NO_LIVE)).toHaveLength(1);
    expect(getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.kind === 'comment')).toHaveLength(0);
    expect(launcher.requests).toHaveLength(0);
  });

  test('approving a ticket needs no Claude', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Chart flickers' }, USER);
    server = startServer({ store, port: 0, claudeLogin: async () => 'out' });
    const body = JSON.stringify({ status: 'done' });
    expect((await fetch(`${server.url}/api/tickets/${id}`, { method: 'PATCH', body })).status).toBe(200);
    expect(getTicket(store, id).status).toBe('done');
  });

  test('a ticket an agent adds waits with its agent, both start once the owner has logged in', async () => {
    const store = testStore();
    const launcher = fakeLauncher();
    let login: ClaudeLogin = 'out';
    const rewritten: string[] = [];
    server = startServer({
      store,
      port: 0,
      launcher,
      changesEveryMs: 10,
      claudeLogin: async () => login,
      rewriter: async ({ text }) => {
        rewritten.push(text);
        return null;
      },
    });
    const { id } = createTicket(store, { app: 'storm', title: 'Chart flickers', agent: SONNET }, agent('s1'));
    setFolder(store);
    await Bun.sleep(100);
    expect([rewritten, launcher.requests, getTicket(store, id).pendingAgent]).toEqual([[], [], SONNET]);
    login = 'in';
    await until(() => launcher.requests.length === 1);
    expect(rewritten).toEqual(['Chart flickers']);
    expect(getTicket(store, id)).toMatchObject({ status: 'doing', pendingAgent: null });
  });

  function post(path: string, body: object): Promise<Response> {
    return fetch(`${server.url}${path}`, { method: 'POST', body: JSON.stringify(body) });
  }
});

function setFolder(store: Store): void {
  store.db.query('UPDATE apps SET paths = ? WHERE key = ?').run(JSON.stringify([tempDir()]), 'storm');
}

function inMs(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

// Claude Code answering `claude auth status` with `answer`. Returns its folder, where it logs its arguments.
function fakeClaude(answer: object | string, code = 0): string {
  const dir = tempDir();
  writeFileSync(join(dir, 'output'), typeof answer === 'string' ? answer : JSON.stringify(answer));
  writeFileSync(join(dir, 'code'), `${code}\n`);
  linkScript(join(dir, 'claude'), CLAUDE);
  process.env.STRIPBAY_CLAUDE = join(dir, 'claude');
  return dir;
}

const CLAUDE = `#!/bin/sh
dir="\${0%/*}"
echo "$@" > "$dir/args"
read -r code < "$dir/code"
cat "$dir/output"
exit "$code"
`;
