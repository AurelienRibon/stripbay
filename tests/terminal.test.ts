import { describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { openInTerminal, terminalSettings, updateTerminalSettings, type TerminalHost } from '../src/core/terminal';
import { createTicket } from '../src/core/tickets';
import type { TerminalApp } from '../src/core/types';
import { startServer } from '../src/server/main';
import { agent, fakeLauncher, liveMap, NO_LIVE, tempDir, testStore } from './helpers';

interface Opened {
  app: TerminalApp;
  cwd: string;
  command: string;
}

// The terminals of a machine for tests: those installed, and what they were asked to open, in order.
function fakeTerminals(installed: TerminalApp[] = ['ghostty', 'terminal']): TerminalHost & { opened: Opened[] } {
  const opened: Opened[] = [];
  return {
    opened,
    installed: () => installed,
    async open(app, cwd, command) {
      opened.push({ app, cwd, command });
    },
  };
}

function ticketWorkedOn(cwd = '/tmp') {
  const store = testStore();
  const { id } = createTicket(store, { app: 'storm', title: 'Chart' }, USER);
  claimTicket(store, id, { ...agent('s1', 'fix/chart'), cwd }, NO_LIVE);
  return { store, id };
}

describe('terminal settings', () => {
  test('start on the first terminal installed, Ghostty before Terminal', () => {
    expect(terminalSettings(tempDir(), fakeTerminals())).toEqual({
      chosen: 'ghostty',
      installed: ['ghostty', 'terminal'],
    });
    expect(terminalSettings(tempDir(), fakeTerminals(['terminal'])).chosen).toBe('terminal');
  });

  test('keep the choice in <home>/.env, and fall back when the terminal chosen is gone', () => {
    const home = tempDir();
    expect(updateTerminalSettings(home, fakeTerminals(), { chosen: 'terminal' }).chosen).toBe('terminal');
    expect(readFileSync(join(home, '.env'), 'utf8')).toBe('TERMINAL_APP=terminal\n');
    expect(terminalSettings(home, fakeTerminals(['ghostty'])).chosen).toBe('ghostty');
    writeFileSync(join(home, '.env'), 'TERMINAL_APP=hyper\n');
    expect(terminalSettings(home, fakeTerminals()).chosen).toBe('ghostty');
  });

  test('refuse a terminal this machine does not have, and choose none where Stripbay opens none', () => {
    expect(() => updateTerminalSettings(tempDir(), fakeTerminals(['terminal']), { chosen: 'ghostty' })).toThrow(
      'Ghostty is not installed on this machine',
    );
    expect(terminalSettings(tempDir(), null)).toEqual({ chosen: null, installed: [] });
  });
});

describe('open in terminal', () => {
  const notRunning = () => NO_LIVE;

  test('resumes a session that is not running in the background, idle, and attaches the chosen terminal to it', async () => {
    const { store, id } = ticketWorkedOn();
    const terminals = fakeTerminals();
    const launcher = fakeLauncher();
    updateTerminalSettings(store.home, terminals, { chosen: 'terminal' });
    expect(await openInTerminal(store, terminals, launcher, id, 's1', notRunning)).toBe('terminal');
    expect(launcher.resumed).toEqual([{ sessionId: 's1', cwd: '/tmp', prompt: null, instructions: '' }]);
    expect(terminals.opened).toEqual([{ app: 'terminal', cwd: '/tmp', command: 'cd /tmp && claude attach job-s1' }]);
    const launched = store.db.query<{ session_id: string }, []>('SELECT session_id FROM launched_sessions').all();
    expect(launched).toEqual([{ session_id: 's1' }]);
  });

  test('attaches to a session at work in the background, not to one already in a terminal', async () => {
    const { store, id } = ticketWorkedOn();
    const terminals = fakeTerminals();
    const launcher = fakeLauncher();
    const working = liveMap({ sessionId: 's1', jobId: 'job1', status: 'busy' });
    await openInTerminal(store, terminals, launcher, id, 's1', () => working);
    expect(terminals.opened.map((each) => each.command)).toEqual(['cd /tmp && claude attach job1']);
    const inTerminal = liveMap({ sessionId: 's1' });
    await expect(openInTerminal(store, terminals, launcher, id, 's1', () => inTerminal)).rejects.toThrow(
      'The session "s1" runs in a terminal already',
    );
    expect(terminals.opened).toHaveLength(1);
    expect(launcher.resumed).toEqual([]);
  });

  test('says why it opens nothing: the folder gone, no terminal, a session that did not work on the ticket', async () => {
    const launcher = fakeLauncher();
    const gone = ticketWorkedOn('/tmp/stripbay-no-such-folder');
    await expect(openInTerminal(gone.store, fakeTerminals(), launcher, gone.id, 's1', notRunning)).rejects.toThrow(
      'The folder the session "s1" worked in is gone: /tmp/stripbay-no-such-folder',
    );
    const { store, id } = ticketWorkedOn();
    await expect(openInTerminal(store, null, launcher, id, 's1', notRunning)).rejects.toThrow(
      'Stripbay opens no terminal on this machine',
    );
    await expect(openInTerminal(store, fakeTerminals(), launcher, id, 's2', notRunning)).rejects.toThrow(
      `No session s2 worked on ${id}`,
    );
    expect(launcher.resumed).toEqual([]);
  });

  test('through the server: the settings, then the click', async () => {
    const { store, id } = ticketWorkedOn();
    const terminals = fakeTerminals();
    const server = startServer({ store, port: 0, terminals, launcher: fakeLauncher() });
    try {
      const settings = await fetch(`${server.url}/api/settings/terminal`);
      expect(await settings.json()).toEqual({ chosen: 'ghostty', installed: ['ghostty', 'terminal'] });
      const refused = await patch(server.url, { chosen: 'hyper' });
      expect(refused.status).toBe(400);
      expect(await (await patch(server.url, { chosen: 'terminal' })).json()).toMatchObject({ chosen: 'terminal' });
      const opened = await fetch(`${server.url}/api/tickets/${id}/sessions/s1/terminal`, { method: 'POST' });
      expect(await opened.json()).toEqual({ opened: 'terminal' });
      expect(terminals.opened.map((each) => each.app)).toEqual(['terminal']);
    } finally {
      await server.stop();
    }
  });
});

function patch(url: string, body: object): Promise<Response> {
  return fetch(`${url}/api/settings/terminal`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
