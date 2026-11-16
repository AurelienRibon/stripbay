import { describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { openInTerminal, terminalSettings, updateTerminalSettings, type TerminalHost } from '../src/core/terminal';
import { createTicket } from '../src/core/tickets';
import type { TerminalApp } from '../src/core/types';
import { startServer } from '../src/server/main';
import { agent, liveMap, NO_LIVE, tempDir, testStore } from './helpers';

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
  const { id } = createTicket(store, { app: 'stoic', title: 'Chart' }, USER);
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

  test('refuse a terminal this machine does not have, and choose none where Docket opens none', () => {
    expect(() => updateTerminalSettings(tempDir(), fakeTerminals(['terminal']), { chosen: 'ghostty' })).toThrow(
      'Ghostty is not installed on this machine',
    );
    expect(terminalSettings(tempDir(), null)).toEqual({ chosen: null, installed: [] });
  });
});

describe('open in terminal', () => {
  test('resumes the session in the chosen terminal, from its folder, with the command the owner would copy', async () => {
    const { store, id } = ticketWorkedOn();
    const terminals = fakeTerminals();
    updateTerminalSettings(store.home, terminals, { chosen: 'terminal' });
    expect(await openInTerminal(store, terminals, id, 's1', NO_LIVE)).toBe('terminal');
    expect(terminals.opened).toEqual([{ app: 'terminal', cwd: '/tmp', command: 'cd /tmp && claude --resume s1' }]);
  });

  test('opens a session at work in the background, not one already in a terminal', async () => {
    const { store, id } = ticketWorkedOn();
    const terminals = fakeTerminals();
    await openInTerminal(store, terminals, id, 's1', liveMap({ sessionId: 's1', jobId: 'job1', status: 'busy' }));
    expect(terminals.opened).toHaveLength(1);
    await expect(openInTerminal(store, terminals, id, 's1', liveMap({ sessionId: 's1' }))).rejects.toThrow(
      'The session "s1" runs in a terminal already',
    );
    expect(terminals.opened).toHaveLength(1);
  });

  test('says why it opens nothing: the folder gone, no terminal, a session that did not work on the ticket', async () => {
    const gone = ticketWorkedOn('/tmp/docket-no-such-folder');
    await expect(openInTerminal(gone.store, fakeTerminals(), gone.id, 's1', NO_LIVE)).rejects.toThrow(
      'The folder the session "s1" worked in is gone: /tmp/docket-no-such-folder',
    );
    const { store, id } = ticketWorkedOn();
    await expect(openInTerminal(store, null, id, 's1', NO_LIVE)).rejects.toThrow(
      'Docket opens no terminal on this machine',
    );
    await expect(openInTerminal(store, fakeTerminals(), id, 's2', NO_LIVE)).rejects.toThrow(
      `No session s2 worked on ${id}`,
    );
  });

  test('through the server: the settings, then the click', async () => {
    const { store, id } = ticketWorkedOn();
    const terminals = fakeTerminals();
    const server = startServer({ store, port: 0, terminals });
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
