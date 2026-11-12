import { describe, expect, test } from 'bun:test';
import { updateApp } from '../src/core/apps';
import { USER } from '../src/core/context';
import type { Store } from '../src/core/db';
import { launchAgent } from '../src/core/launch';
import { createTicket, getTicketDetail, setStatus } from '../src/core/tickets';
import type { AgentLaunch } from '../src/core/types';
import { fakeLauncher, liveMap, NO_LIVE, tempDir, testStore } from './helpers';

const OPUS: AgentLaunch = { model: 'claude-opus-5-5', effort: 'high' };

// The test app, with a folder for agents to work in.
function storeWithFolder(): { store: Store; folder: string } {
  const store = testStore();
  const [folder] = updateApp(store, 'stoic', { paths: [tempDir()] }).paths;
  if (!folder) throw new Error('The app has no folder');
  return { store, folder };
}

describe('launch', () => {
  test('starts an agent in the folder of the app and claims the ticket for it', async () => {
    const { store, folder } = storeWithFolder();
    const launcher = fakeLauncher();
    const { id } = createTicket(store, { app: 'stoic', title: 'Fix the chart' }, USER);
    const launched = await launchAgent(store, launcher, id, OPUS, () => NO_LIVE);
    expect(launcher.requests).toEqual([
      { ...OPUS, cwd: folder, prompt: `Use the docket skill: claim ${id} (Fix the chart) and work on it.` },
    ]);
    expect(launched.status).toBe('doing');
    const detail = getTicketDetail(store, id, NO_LIVE);
    expect(detail.sessions).toMatchObject([{ sessionId: 's1', cwd: folder }]);
    expect(detail.events.slice(1)).toMatchObject([
      { kind: 'system', author: 'user', title: 'Agent launched: Opus 5.5, high effort' },
      { kind: 'system', author: 'agent', title: 'Status: todo → doing', sessionId: 's1' },
    ]);
  });

  test('is refused while a running session holds the ticket, and takes over once it ended', async () => {
    const { store } = storeWithFolder();
    const launcher = fakeLauncher();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    await launchAgent(store, launcher, id, OPUS, () => NO_LIVE);
    const running = liveMap({ sessionId: 's1', name: 'stoic - chart' });
    expect(launchAgent(store, launcher, id, OPUS, () => running)).rejects.toThrow(
      'held by the running session "stoic - chart" (s1)',
    );
    expect(launcher.requests).toHaveLength(1);
    await launchAgent(store, launcher, id, OPUS, () => NO_LIVE);
    expect(getTicketDetail(store, id, NO_LIVE).events.at(-1)?.title).toBe('Claimed, taking over from s1');
  });

  test('is refused on a ticket that waits on the owner, or whose app has no folder', async () => {
    const { store } = storeWithFolder();
    const launcher = fakeLauncher();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    setStatus(store, id, 'review', USER);
    expect(launchAgent(store, launcher, id, OPUS, () => NO_LIVE)).rejects.toThrow(`${id} is in review`);
    setStatus(store, id, 'todo', USER);
    updateApp(store, 'stoic', { paths: ['/nowhere/at/all'] });
    expect(launchAgent(store, launcher, id, OPUS, () => NO_LIVE)).rejects.toThrow('has no folder on this machine');
    expect(launcher.requests).toEqual([]);
  });

  test('leaves the ticket as it was when Claude Code starts nothing', async () => {
    const { store } = storeWithFolder();
    const launcher = fakeLauncher();
    launcher.error = 'Workspace not trusted';
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    expect(launchAgent(store, launcher, id, OPUS, () => NO_LIVE)).rejects.toThrow('Workspace not trusted');
    expect(getTicketDetail(store, id, NO_LIVE)).toMatchObject({ status: 'todo', sessions: [] });
  });
});
