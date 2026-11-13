import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { agentPresets } from '../src/core/agent-presets';
import { updateApp } from '../src/core/apps';
import { branchName } from '../src/core/branch-name';
import { USER } from '../src/core/context';
import type { Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { launchAgent, stopAgent } from '../src/core/launch';
import type { LiveMap } from '../src/core/live';
import { createTicket, getTicketDetail, setStatus } from '../src/core/tickets';
import type { AgentLaunch } from '../src/core/types';
import { agent, fakeLauncher, liveMap, NO_LIVE, tempDir, testStore, type FakeLauncher } from './helpers';

const OPUS: AgentLaunch = { model: 'claude-opus-5-5', effort: 'high' };

// The test app, with a folder for agents to work in.
function storeWithFolder(): { store: Store; folder: string } {
  const store = testStore();
  const [folder] = updateApp(store, 'stoic', { paths: [tempDir()] }).paths;
  if (!folder) throw new Error('The app has no folder');
  return { store, folder };
}

describe('launch', () => {
  test('starts an agent in a worktree of its own and claims the ticket for it, resumed from the app folder', async () => {
    const { store, folder } = storeWithFolder();
    const launcher = fakeLauncher();
    const { id } = createTicket(store, { app: 'stoic', title: 'Fix the chart' }, USER);
    const launched = await launchAgent(store, launcher, id, OPUS, () => NO_LIVE);
    const branch = `${id.toLowerCase()}-fix-the-chart`;
    expect(launcher.requests).toMatchObject([{ ...OPUS, cwd: join(folder, 'worktrees', branch) }]);
    expect(launched).toMatchObject({ status: 'doing', branch });
    const detail = getTicketDetail(store, id, NO_LIVE);
    expect(detail.sessions).toMatchObject([{ sessionId: 's1', cwd: folder, branch }]);
    expect(detail.events.slice(1)).toMatchObject([
      { kind: 'system', author: 'user', title: 'Agent launched: Opus 5.5, high effort' },
      { kind: 'system', author: 'agent', title: 'Status: todo → doing', sessionId: 's1' },
    ]);
    expect(agentPresets(store)).toEqual([OPUS]);
  });

  test('prompts with the skill as a slash command, where the agent is and the whole ticket', async () => {
    const { store } = storeWithFolder();
    const launcher = fakeLauncher();
    const { id } = createTicket(store, { app: 'stoic', title: 'Fix the chart', body: 'It glitches on phones.' }, USER);
    addEntry(store, id, { kind: 'comment', title: 'Keep the old colors' }, USER);
    await launchAgent(store, launcher, id, OPUS, () => NO_LIVE);
    const [brief, blank, header, ...ticket] = launcher.requests[0]?.prompt.split('\n') ?? [];
    expect(brief).toBe(
      `/docket Work on ${id} (Fix the chart). It is already claimed for you. ` +
        'You are in its worktree, on its branch: work here, do not make another one.',
    );
    expect([blank, header]).toEqual(['', `${id} [feature · normal · todo] Fix the chart`]);
    expect(ticket).toContain('It glitches on phones.');
    expect(ticket.at(-1)).toEndWith('comment (user) Keep the old colors');
  });

  test('starts in the folder of the app when it is in no git repository', async () => {
    const { store, folder } = storeWithFolder();
    const launcher = fakeLauncher();
    launcher.repository = false;
    const { id } = createTicket(store, { app: 'stoic', title: 'Fix the chart' }, USER);
    const launched = await launchAgent(store, launcher, id, OPUS, () => NO_LIVE);
    expect(launcher.requests).toMatchObject([{ cwd: folder }]);
    expect(launcher.requests[0]?.prompt).toStartWith(
      `/docket Work on ${id} (Fix the chart). It is already claimed for you. ` +
        'No worktree was made for it: make yours in the repository you work in.\n',
    );
    expect(launched.branch).toBeNull();
    expect(getTicketDetail(store, id, NO_LIVE).sessions).toMatchObject([{ sessionId: 's1', cwd: folder }]);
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

describe('stop', () => {
  // A ticket an agent was launched on, and its session running in the background as job1.
  async function launched(): Promise<{ store: Store; launcher: FakeLauncher; id: string; live: LiveMap }> {
    const { store } = storeWithFolder();
    const launcher = fakeLauncher();
    const { id } = createTicket(store, { app: 'stoic', title: 'Fix the chart' }, USER);
    await launchAgent(store, launcher, id, OPUS, () => NO_LIVE);
    return { store, launcher, id, live: liveMap({ sessionId: 's1', name: 'stoic - chart', jobId: 'job1' }) };
  }

  test('stops the background session and puts the ticket it held back to todo', async () => {
    const { store, launcher, id, live } = await launched();
    const stopped = await stopAgent(store, launcher, id, 's1', () => live);
    expect(launcher.stopped).toEqual(['job1']);
    expect(stopped.status).toBe('todo');
    const detail = getTicketDetail(store, id, NO_LIVE);
    expect(detail.events.slice(-2)).toMatchObject([
      { kind: 'system', author: 'user', title: 'Agent stopped: stoic - chart' },
      { kind: 'system', author: 'user', title: 'Status: doing → todo' },
    ]);
    expect(detail.sessions).toMatchObject([{ sessionId: 's1', claimed: false }]);
  });

  test('leaves the status of a ticket the session no longer holds', async () => {
    const { store, launcher, id, live } = await launched();
    expect(getTicketDetail(store, id, live).sessions).toMatchObject([{ sessionId: 's1', claimed: true }]);
    setStatus(store, id, 'review', agent('s1'));
    expect((await stopAgent(store, launcher, id, 's1', () => live)).status).toBe('review');
    expect(launcher.stopped).toEqual(['job1']);
  });

  test('is refused for a session in a terminal, one that ended or that never worked on the ticket', async () => {
    const { store, launcher, id } = await launched();
    const inTerminal = liveMap({ sessionId: 's1', name: 'stoic - chart' });
    expect(stopAgent(store, launcher, id, 's1', () => inTerminal)).rejects.toThrow('runs in a terminal');
    expect(stopAgent(store, launcher, id, 's1', () => NO_LIVE)).rejects.toThrow('is not running anymore');
    expect(stopAgent(store, launcher, id, 's9', () => inTerminal)).rejects.toThrow(`No session s9 worked on ${id}`);
    expect(launcher.stopped).toEqual([]);
    expect(getTicketDetail(store, id, NO_LIVE).status).toBe('doing');
  });

  test('leaves the ticket as it was when Claude Code stops nothing', async () => {
    const { store, launcher, id, live } = await launched();
    launcher.error = "No job matching 'job1'";
    expect(stopAgent(store, launcher, id, 's1', () => live)).rejects.toThrow("No job matching 'job1'");
    expect(getTicketDetail(store, id, NO_LIVE).status).toBe('doing');
  });
});

describe('branch name', () => {
  const ticket = { id: 'DOCK-40', slug: null };

  test('is the ticket id then the words of the quick add rewrite, in English', () => {
    expect(branchName({ ...ticket, title: 'Noms de branche lisibles', slug: 'readable-branch-names' })).toBe(
      'dock-40-readable-branch-names',
    );
  });

  test('else takes the first words of the title, without accents, as many whole ones as fit in 40 characters', () => {
    const title = 'Générer des noms de branche lisibles lors du rename/détection';
    expect(branchName({ ...ticket, title })).toBe('dock-40-generer-des-noms-de-branche-lisibles');
    expect(branchName({ ...ticket, title: "L'export CSV (v2) plante à 100 %" })).toBe(
      'dock-40-l-export-csv-v2-plante-a-100',
    );
    expect(branchName({ ...ticket, title: 'x'.repeat(50) })).toBe(`dock-40-${'x'.repeat(40)}`);
  });

  test('is the id alone when the title has no word in latin letters', () => {
    expect(branchName({ ...ticket, title: '🔥 ⚡️' })).toBe('dock-40');
    expect(branchName({ ...ticket, title: '图表闪烁' })).toBe('dock-40');
  });
});
