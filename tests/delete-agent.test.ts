import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { artifactPath } from '../src/core/artifacts';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso, type Store } from '../src/core/db';
import { deleteAgent } from '../src/core/delete-agent';
import { deletedAgents } from '../src/core/delete-agent-rules';
import { addEntry } from '../src/core/journal';
import { finishedSessions, recordLaunchedSession } from '../src/core/launched';
import { isMovable } from '../src/core/move-rules';
import { openRequests } from '../src/core/requests';
import { createTicket, getTicketDetail, setStatus } from '../src/core/tickets';
import type { TicketStatus } from '../src/core/types';
import { agent, liveMap, NO_LIVE, testStore } from './helpers';

const BRANCH = 'storm-1-post-kit';

describe('delete agent', () => {
  // A ticket an agent claimed and journaled on, with a file, before it stopped.
  function worked(): { store: Store; id: string; file: string } {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Post kit' }, USER);
    recordLaunchedSession(store, 's1', nowIso());
    claimTicket(store, id, agent('s1', BRANCH), NO_LIVE);
    const shot = { type: 'bytes' as const, name: 'shot.png', data: new Uint8Array([1]), caption: '' };
    const entry = addEntry(store, id, { kind: 'progress', title: 'Kit', attachments: [shot] }, agent('s1', BRANCH));
    const [artifact] = entry.artifacts;
    const file = artifact && artifactPath(store.home, artifact);
    if (!file) throw new Error('The entry kept no file');
    return { store, id, file };
  }

  function statusWithout(sessionId: string, store: Store, id: string): TicketStatus {
    return deleteAgent(store, id, sessionId, NO_LIVE).status;
  }

  test('keeps what the agent wrote, its files and its branch, and leaves the ticket to do', () => {
    const { store, id, file } = worked();
    expect(deleteAgent(store, id, 's1', NO_LIVE)).toMatchObject({ status: 'todo', branch: BRANCH });
    const detail = getTicketDetail(store, id, NO_LIVE);
    expect(detail.sessions).toEqual([]);
    expect(detail.events.map((event) => [event.author, event.title])).toEqual([
      ['user', 'Created'],
      ['agent', 'Status: todo → doing'],
      ['agent', 'Kit'],
      ['user', 'Status: doing → todo'],
      ['user', 'Agent deleted: s1'],
    ]);
    expect(existsSync(file)).toBe(true);
    expect(deletedAgents(detail.events)).toEqual(new Map([['s1', 's1']]));
  });

  test('leaves a ticket in review or blocked to do, for another agent to take over', () => {
    for (const status of ['review', 'blocked'] as const) {
      const { store, id } = worked();
      setStatus(store, id, status, agent('s1', BRANCH));
      expect(statusWithout('s1', store, id)).toBe('todo');
      expect(claimTicket(store, id, agent('s2', BRANCH), NO_LIVE).status).toBe('doing');
    }
  });

  test('leaves a ticket another agent worked on since, or a closed one, as it is', () => {
    const { store, id } = worked();
    claimTicket(store, id, agent('s2', BRANCH), NO_LIVE, true);
    setStatus(store, id, 'review', agent('s2', BRANCH));
    expect(statusWithout('s1', store, id)).toBe('review');
    setStatus(store, id, 'done', USER);
    expect(statusWithout('s2', store, id)).toBe('done');
  });

  test('ends the requests the agent left open, not those of another', () => {
    const { store, id } = worked();
    addEntry(store, id, { kind: 'request', title: 'Set the key' }, agent('s1', BRANCH));
    claimTicket(store, id, agent('s2', BRANCH), NO_LIVE, true);
    addEntry(store, id, { kind: 'request', title: 'Open the port' }, agent('s2', BRANCH));
    deleteAgent(store, id, 's1', NO_LIVE);
    expect(openRequests(store, id).map((request) => request.title)).toEqual(['Open the port']);
    const ended = getTicketDetail(store, id, NO_LIVE).events.find((event) => event.title === 'Set the key');
    expect(ended?.handled?.by).toBe('agent');
  });

  test('keeps the ticket in its app while the branch of the agent is named after it', () => {
    const { store, id } = worked();
    deleteAgent(store, id, 's1', NO_LIVE);
    expect(isMovable(getTicketDetail(store, id, NO_LIVE))).toBe(false);
  });

  test('lets Stripbay take the session out of Claude Code at once', () => {
    const { store, id } = worked();
    expect(finishedSessions(store, NO_LIVE)).toEqual([]);
    deleteAgent(store, id, 's1', NO_LIVE);
    expect(finishedSessions(store, NO_LIVE)).toEqual(['s1']);
  });

  test('is refused for a session still running, or one that never worked on the ticket', () => {
    const { store, id } = worked();
    const running = liveMap({ sessionId: 's1', name: 'storm - post kit' });
    expect(() => deleteAgent(store, id, 's1', running)).toThrow('is still running: stop it first');
    expect(() => deleteAgent(store, id, 's9', NO_LIVE)).toThrow(`No session s9 worked on ${id}`);
    expect(getTicketDetail(store, id, NO_LIVE).sessions).toHaveLength(1);
  });
});
