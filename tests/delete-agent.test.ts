import { describe, expect, test } from 'bun:test';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { artifactPath, artifactStorage } from '../src/core/artifacts';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { recordLaunchedSession, finishedSessions } from '../src/core/launched';
import { deleteAgent } from '../src/core/delete-agent';
import { nowIso, type Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { isMovable } from '../src/core/move-rules';
import { createTicket, getTicketDetail } from '../src/core/tickets';
import { agent, liveMap, NO_LIVE, tempDir, testStore } from './helpers';

const BRANCH = 'storm-1-wrong-app';

describe('delete agent', () => {
  // A ticket an agent launched by mistake claimed and journaled on, with a file, before it was stopped.
  function mistake(): { store: Store; id: string; file: string } {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Wrong app' }, USER);
    recordLaunchedSession(store, 's1', nowIso());
    claimTicket(store, id, agent('s1', BRANCH), NO_LIVE);
    const shot = { type: 'bytes' as const, name: 'shot.png', data: new Uint8Array([1]), caption: '' };
    const entry = addEntry(store, id, { kind: 'progress', title: 'Looking', attachments: [shot] }, agent('s1', BRANCH));
    const [artifact] = entry.artifacts;
    const file = artifact && artifactPath(store.home, artifact);
    if (!file) throw new Error('The entry kept no file');
    return { store, id, file };
  }

  test('leaves the ticket to do, with no session, branch, entry or file of the agent', () => {
    const { store, id, file } = mistake();
    const deleted = deleteAgent(store, id, 's1', NO_LIVE);
    expect(deleted).toMatchObject({ status: 'todo', branch: null });
    const detail = getTicketDetail(store, id, NO_LIVE);
    expect(detail.sessions).toEqual([]);
    expect(detail.events.map((event) => [event.author, event.title])).toEqual([
      ['user', 'Created'],
      ['user', 'Status: doing → todo'],
      ['user', 'Agent deleted: s1'],
    ]);
    expect(existsSync(file)).toBe(false);
    expect(isMovable(detail)).toBe(true);
  });

  test('removes a folder the agent attached, with all it holds', () => {
    const { store, id } = mistake();
    const site = tempDir();
    writeFileSync(join(site, 'index.html'), '<h1>1</h1>');
    const attachment = { type: 'file' as const, path: site, caption: '' };
    const entry = addEntry(
      store,
      id,
      { kind: 'progress', title: 'Pages', attachments: [attachment] },
      agent('s1', BRANCH),
    );
    const [report] = entry.artifacts;
    const folder = report && artifactStorage(store.home, report);
    if (!folder) throw new Error('The entry kept no folder');
    expect(existsSync(join(folder, 'index.html'))).toBe(true);
    deleteAgent(store, id, 's1', NO_LIVE);
    expect(existsSync(folder)).toBe(false);
  });

  test('lets Stripbay take the session out of Claude Code at once', () => {
    const { store, id } = mistake();
    expect(finishedSessions(store, NO_LIVE)).toEqual([]);
    deleteAgent(store, id, 's1', NO_LIVE);
    expect(finishedSessions(store, NO_LIVE)).toEqual(['s1']);
  });

  test('keeps the other sessions, their entries and the branch they work on', () => {
    const { store, id } = mistake();
    claimTicket(store, id, agent('s2', BRANCH), NO_LIVE, true);
    addEntry(store, id, { kind: 'progress', title: 'Taking over' }, agent('s2', BRANCH));
    const deleted = deleteAgent(store, id, 's1', NO_LIVE);
    expect(deleted).toMatchObject({ status: 'doing', branch: BRANCH });
    const detail = getTicketDetail(store, id, NO_LIVE);
    expect(detail.sessions).toMatchObject([{ sessionId: 's2', claimed: true }]);
    expect(detail.events.some((event) => event.title === 'Taking over')).toBe(true);
    expect(detail.events.some((event) => event.title === 'Looking')).toBe(false);
  });

  test('is refused for a session still running, or one that never worked on the ticket', () => {
    const { store, id } = mistake();
    const running = liveMap({ sessionId: 's1', name: 'storm - wrong app' });
    expect(() => deleteAgent(store, id, 's1', running)).toThrow('is still running: stop it first');
    expect(() => deleteAgent(store, id, 's9', NO_LIVE)).toThrow(`No session s9 worked on ${id}`);
    expect(getTicketDetail(store, id, NO_LIVE).sessions).toHaveLength(1);
  });
});
