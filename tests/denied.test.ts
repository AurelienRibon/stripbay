import { describe, expect, test } from 'bun:test';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import type { Store } from '../src/core/db';
import { isAllowed, requestDenied, type Denial } from '../src/core/denied';
import { getEvent } from '../src/core/events';
import { pendingExplanations, setExplanation } from '../src/core/explain';
import { addEntry } from '../src/core/journal';
import { checkOwnerActions } from '../src/core/owner-actions';
import { handleRequest, openRequests } from '../src/core/requests';
import { createTicket, getTicket, setStatus } from '../src/core/tickets';
import type { CallExplanation } from '../src/core/types';
import { agent, NO_LIVE, runCli, testStore } from './helpers';

const RESTART = `ssh ubuntu@box 'pm2 restart api'`;

describe('a call auto mode refused', () => {
  test('becomes a request of the agent on the ticket it holds, with the command and the reason', () => {
    const store = testStore();
    const id = claimed(store, 'Deploy the fix');
    const request = requestDenied(store, denial(RESTART));

    expect(request).toMatchObject({
      ticketId: id,
      kind: 'request',
      author: 'agent',
      sessionId: 's1',
      title: `Allow the command: ${RESTART}`,
      body: `The auto mode of Claude Code refused it: [Remote Shell Writes]\n\n\`\`\`sh\n${RESTART}\n\`\`\``,
      handled: null,
      denied: { tool: 'Bash', action: RESTART, allowed: null },
    });
    expect(getTicket(store, id).status).toBe('doing');
    expect(openRequests(store, id)).toHaveLength(1);
  });

  test('is requested once while the owner has not answered, and never again once he refused', () => {
    const store = testStore();
    const id = claimed(store, 'Deploy the fix');
    const request = requestDenied(store, denial(RESTART));
    expect(requestDenied(store, denial(RESTART, 'Another description'))).toBeNull();
    expect(requestDenied(store, denial('pm2 logs'))).not.toBeNull();

    handleRequest(store, request?.id ?? 0, USER, '', 'refused');
    expect(requestDenied(store, denial(RESTART))).toBeNull();
    expect(isAllowed(store, denial(RESTART))).toBe(false);
    expect(openRequests(store, id).map((open) => open.title)).toEqual(['Allow the command: pm2 logs']);
  });

  test('goes through once allowed: that very call, for that session, while the ticket is open', () => {
    const store = testStore();
    const id = claimed(store, 'Deploy the fix');
    const request = requestDenied(store, denial(RESTART));
    expect(isAllowed(store, denial(RESTART))).toBe(false);

    const handled = handleRequest(store, request?.id ?? 0, USER, '', 'allowed');
    expect(handled).toMatchObject({ handled: { by: 'user' }, denied: { allowed: true } });
    expect(isAllowed(store, denial(RESTART, 'Another description'))).toBe(true);
    expect(isAllowed(store, denial(`${RESTART} && rm -rf /`))).toBe(false);
    expect(isAllowed(store, { ...denial(RESTART), sessionId: 's2' })).toBe(false);
    expect(isAllowed(store, { ...denial(RESTART), tool: 'PowerShell' })).toBe(false);

    setStatus(store, id, 'dropped', USER);
    expect(isAllowed(store, denial(RESTART))).toBe(false);
  });

  test('of another tool is told apart by its whole input, whatever the order of its keys', () => {
    const store = testStore();
    claimed(store, 'Post the report');
    const call = { sessionId: 's1', tool: 'mcp__slack__post', reason: '' };
    const request = requestDenied(store, { ...call, input: { channel: 'ops', text: 'Done' } });
    expect(request).toMatchObject({ title: 'Allow a mcp__slack__post call' });
    expect(request?.body).toContain('no reason given');
    expect(request?.body).toContain('"channel": "ops"');

    handleRequest(store, request?.id ?? 0, USER, '', 'allowed');
    expect(isAllowed(store, { ...call, input: { text: 'Done', channel: 'ops' } })).toBe(true);
    expect(isAllowed(store, { ...call, input: { text: 'Done', channel: 'general' } })).toBe(false);
  });

  test('is requested on the open ticket the session was last seen on, when it holds none', () => {
    const store = testStore();
    const closed = claimed(store, 'Closed');
    setStatus(store, closed, 'dropped', USER);
    expect(requestDenied(store, denial(RESTART))).toBeNull();
    expect(requestDenied(store, { ...denial(RESTART), sessionId: 'unknown' })).toBeNull();

    const { id } = createTicket(store, { app: 'stoic', title: 'In review' }, USER);
    addEntry(store, id, { kind: 'summary', title: 'Done' }, agent('s1'));
    expect(requestDenied(store, denial(RESTART))).toMatchObject({ ticketId: id });
    expect(getTicket(store, id).status).toBe('review');
  });

  test('waits for a model to explain it, and keeps what it said', () => {
    const store = testStore();
    const id = claimed(store, 'Deploy the fix');
    const explained = requestDenied(store, denial(RESTART))?.id ?? 0;
    const failed = requestDenied(store, denial('pm2 logs'))?.id ?? 0;
    const empty = requestDenied(store, denial('pm2 list'))?.id ?? 0;
    expect(getEvent(store, explained).denied).toMatchObject({ explanation: null, explaining: true });
    expect(pendingExplanations(store)).toMatchObject([
      { eventId: explained, sessionId: 's1', ticket: { id, title: 'Deploy the fix' }, tool: 'Bash' },
      { eventId: failed },
      { eventId: empty },
    ]);
    expect(pendingExplanations(store)[0]?.request).toContain(`[Remote Shell Writes]\n\n\`\`\`sh\n${RESTART}`);

    setExplanation(store, explained, EXPLANATION);
    setExplanation(store, failed, null);
    setExplanation(store, empty, { ...EXPLANATION, summary: ' ' });
    expect(getEvent(store, explained).denied).toMatchObject({ explanation: EXPLANATION, explaining: false });
    expect(getEvent(store, failed).denied).toMatchObject({ explanation: null, explaining: false });
    expect(getEvent(store, empty).denied).toMatchObject({ explanation: null, explaining: false });
    expect(pendingExplanations(store)).toEqual([]);
    expect(getEvent(store, explained).title).toBe(`Allow the command: ${RESTART}`); // what the agent is told
  });

  test('takes a verdict, a request the agent made itself does not', () => {
    const store = testStore();
    const id = claimed(store, 'Deploy the fix');
    const own = addEntry(store, id, { kind: 'request', title: 'A key' }, agent('s1'));
    expect(() => handleRequest(store, own.id, USER, '', 'allowed')).toThrow('is not of a call auto mode refused');
    expect(openRequests(store, id)).toHaveLength(1);
  });

  test('is told to the agent by its claim: the request made for it, then the verdict of the owner', async () => {
    const store = testStore();
    const id = claimed(store, 'Deploy the fix');
    const cursor = checkOwnerActions(store, [id], null).since;
    const allowed = requestDenied(store, denial(RESTART));
    const refused = requestDenied(store, denial('pm2 delete api'));
    addEntry(store, id, { kind: 'comment', title: 'Restart is enough' }, USER);
    handleRequest(store, refused?.id ?? 0, USER, '', 'refused');
    handleRequest(store, allowed?.id ?? 0, USER, '', 'allowed');

    expect(checkOwnerActions(store, [id], cursor).actions).toMatchObject([
      { kind: 'requested', note: `Allow the command: ${RESTART}` },
      { kind: 'requested', note: 'Allow the command: pm2 delete api' },
      { kind: 'refused', note: 'Allow the command: pm2 delete api', comment: { title: 'Restart is enough' } },
      { kind: 'allowed', note: `Allow the command: ${RESTART}`, comment: null },
    ]);

    const { stdout } = await runCli(store.home, ['claim', id, '--timeout', '0.02'], { sessionId: 's1' });
    expect(stdout.split('\n').slice(0, -1)).toEqual([
      `${id} request refused: Allow the command: pm2 delete api`,
      '    Restart is enough',
      '    → Do not make that call, nor a variant of it. Go on without it, or docket blocked if you cannot.',
      `${id} request allowed: Allow the command: ${RESTART}`,
      '    → The owner allowed it in Docket: make the very same call again, unchanged.',
      '    → A hook of Docket lets it through for your session on this ticket, whatever auto mode said of it before.',
    ]);
  }, 30_000);
});

const EXPLANATION: CallExplanation = {
  summary: 'Restarts the API on the box',
  purpose: 'To put the fix online.',
  risk: 'The API is down for a few seconds.',
  steps: [{ code: 'pm2 restart api', does: 'restarts the API process' }],
};

function claimed(store: Store, title: string): string {
  const { id } = createTicket(store, { app: 'stoic', title }, USER);
  claimTicket(store, id, agent('s1'), NO_LIVE);
  return id;
}

function denial(command: string, description = 'Restart the API'): Denial {
  return { sessionId: 's1', tool: 'Bash', input: { command, description }, reason: '[Remote Shell Writes]' };
}
