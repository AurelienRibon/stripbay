import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { listen, type Listener } from '../src/cli/listen';
import { updateApp } from '../src/core/apps';
import { USER } from '../src/core/context';
import { nowIso, openStore, type Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { launchAgent } from '../src/core/launch';
import type { LiveMap } from '../src/core/live';
import { checkOwnerActions } from '../src/core/owner-actions';
import { handleRequest } from '../src/core/requests';
import { deliverWords, WORDS_WAIT_MS, wordsWay } from '../src/core/resume';
import { createTicket, getTicket, getTicketDetail, setStatus } from '../src/core/tickets';
import { transcriptPath } from '../src/core/transcript-tail';
import { deliveries } from '../web/src/ticket/sessions';
import { agent, fakeLauncher, liveMap, NO_LIVE, QUICK_LISTENER, tempDir, testStore } from './helpers';

const SITTING = { sessionId: 's1', jobId: 'job1', status: 'shell' };
const BUSY = { sessionId: 's1', jobId: 'job1', status: 'busy' };

describe('the way the owner words go', () => {
  test('as his message to a session sitting in the background, through the claim otherwise', () => {
    const store = testStore();
    const id = ticketOfS1(store);
    addEntry(store, id, { kind: 'comment', title: 'Make it blue' }, USER);
    const words = checkOwnerActions(store, [id], null, 's1').actions;
    const way = (session: Parameters<typeof liveMap>[0]) => wordsWay(words, liveMap(session).get('s1'));

    expect(way(SITTING)).toBe('message');
    expect(way({ ...SITTING, status: 'idle' })).toBe('message');
    expect(way({ sessionId: 's1', status: 'shell' })).toBe('claim'); // in a terminal
    expect(wordsWay(words, undefined)).toBe('claim');
    expect(wordsWay([], liveMap(SITTING).get('s1'))).toBe('claim'); // nothing he wrote
  });

  test('in the middle of a turn in the background, words wait a while for its end, through the claim after', () => {
    const store = testStore();
    const id = ticketOfS1(store);
    addEntry(store, id, { kind: 'comment', title: 'Deploy it now' }, USER);
    const words = checkOwnerActions(store, [id], null, 's1').actions;
    const busy = liveMap(BUSY).get('s1');

    expect(wordsWay(words, busy)).toBe('later');
    expect(wordsWay(words, busy, Date.now() + WORDS_WAIT_MS)).toBe('claim'); // a long turn: heard all the same
  });

  test('the answer to a request waits for the end of a turn in the background, however long', () => {
    const store = testStore();
    const id = ticketOfS1(store);
    answerRequest(store, id, 'ok');
    const answer = checkOwnerActions(store, [id], null, 's1').actions;

    expect(answer.map((action) => action.kind)).toEqual(['handled']);
    expect(wordsWay(answer, liveMap(BUSY).get('s1'), Date.now() + WORDS_WAIT_MS)).toBe('later');
    expect(wordsWay(answer, liveMap({ ...BUSY, status: 'waiting' }).get('s1'))).toBe('claim');
    expect(wordsWay(answer, liveMap({ sessionId: 's1', status: 'busy' }).get('s1'))).toBe('claim');
  });
});

describe('deliver words', () => {
  test('stops the session and resumes it with his words as its prompt, which its claim repeats none of', async () => {
    const { store, launcher, id } = await launched();
    answerRequest(store, id, 'je t’autorise le deploy');

    await deliverWords(store, launcher, id, 's1', () => liveMap(SITTING), tempDir());
    expect(launcher.stopped).toEqual(['job1']);
    expect(launcher.resumed).toHaveLength(1);
    expect(launcher.resumed[0]?.prompt).toStartWith(
      `Stripbay resumed you on ${id}, for what the owner wrote there: his words come to you as his own message. ` +
        `Run \`stripbay claim ${id}\` with the Monitor tool again (it repeats none of it), then act on them.\n\n` +
        `${id} request handled: Deploy the server\n    je t’autorise le deploy\n    → His words say`,
    );
    expect(checkOwnerActions(store, [id], null, 's1').actions).toEqual([]);
    expect(getTicketDetail(store, id, NO_LIVE).events.at(-1)?.title).toStartWith('Request handled');
  });

  test('is refused for a session in a terminal, in the middle of a turn, at work in the background, or not told anything', async () => {
    const { store, launcher, id } = await launched();
    const projects = tempDir();
    const deliver = (live: LiveMap) => deliverWords(store, launcher, id, 's1', () => live, projects);
    expect(deliver(liveMap(SITTING))).rejects.toThrow('has no words of the owner to hear');
    addEntry(store, id, { kind: 'comment', title: 'Make it blue' }, USER);

    expect(deliver(NO_LIVE)).rejects.toThrow('is not running');
    expect(deliver(liveMap({ sessionId: 's1', status: 'shell' }))).rejects.toThrow('runs in a terminal');
    expect(deliver(liveMap(BUSY))).rejects.toThrow('is in the middle of a turn');
    runsInBackground(projects, 's1', '/tmp', 'bun run dev');
    expect(deliver(liveMap(SITTING))).rejects.toThrow('runs commands in the background');
    expect(launcher.stopped).toEqual([]);
    expect(launcher.resumed).toEqual([]);
  });
});

describe('the claim, on the owner words', () => {
  test('hands them to the server when its session sits in the background, and prints none of them', async () => {
    const store = testStore();
    const id = ticketOfS1(store);
    addEntry(store, id, { kind: 'comment', title: 'Make it blue' }, USER);
    const { printed, brought } = await listenFor(store, id, () => liveMap(SITTING), true);
    expect(brought).toEqual([[id, 's1']]);
    expect(printed).toEqual([]);
  });

  test('prints them when the server does not bring them, or the session is in a terminal', async () => {
    const store = testStore();
    const id = ticketOfS1(store);
    addEntry(store, id, { kind: 'comment', title: 'Make it blue' }, USER);
    const refused = await listenFor(store, id, () => liveMap(SITTING), false);
    expect(refused.brought).toEqual([[id, 's1']]);
    expect(refused.printed).toEqual([expect.stringContaining(`${id} comment: Make it blue\n`)]);

    addEntry(store, id, { kind: 'comment', title: 'And the border' }, USER);
    const inTerminal = await listenFor(store, id, () => liveMap({ sessionId: 's1', status: 'shell' }), true);
    expect(inTerminal.brought).toEqual([]);
    expect(inTerminal.printed).toEqual([expect.stringContaining(`${id} comment: And the border\n`)]);
  });

  test('holds the answer to a request until the turn of the session ends, then hands it over', async () => {
    const store = testStore();
    const id = ticketOfS1(store);
    answerRequest(store, id, 'ok');
    let live = liveMap(BUSY);
    const listening = listenFor(store, id, () => live, true, 2000);
    await Bun.sleep(100);
    addEntry(store, id, { kind: 'comment', title: 'Then the docs' }, USER);
    await Bun.sleep(100);
    live = liveMap(SITTING);
    const { printed, brought } = await listening;
    expect(brought).toEqual([[id, 's1']]);
    expect(printed).toEqual([]);
  });

  test('holds a comment written in the middle of a turn until it ends, then hands it over', async () => {
    const store = testStore();
    const id = ticketOfS1(store);
    setStatus(store, id, 'review', agent('s1'));
    addEntry(store, id, { kind: 'comment', title: 'Deploy it now' }, USER);
    let live = liveMap(BUSY);
    const listening = listenFor(store, id, () => live, true, 2000);
    await Bun.sleep(200);
    expect(getTicket(store, id).status).toBe('doing'); // taken back while they wait
    addEntry(store, id, { kind: 'progress', title: 'Still on it' }, agent('s1')); // the turn goes on
    await Bun.sleep(100);
    expect(checkOwnerActions(store, [id], null, 's1').actions).toHaveLength(1); // what the server brings
    expect(receipt(store, id)).toBe('Delivering');
    live = liveMap(SITTING);
    const { printed, brought } = await listening;
    expect(brought).toEqual([[id, 's1']]);
    expect(printed).toEqual([]);
  });

  test('keeps a comment the agent writes past before its claim looks, still delivering', async () => {
    const store = testStore();
    const id = ticketOfS1(store);
    let live = liveMap(BUSY);
    const listening = listenFor(store, id, () => live, true, 2000);
    await Bun.sleep(100);
    const ui = openStore(store.home); // the claim sees what other processes write
    addEntry(ui, id, { kind: 'comment', title: 'Deploy it now' }, USER);
    addEntry(ui, id, { kind: 'progress', title: 'Still on it' }, agent('s1'));
    await Bun.sleep(200);
    expect(checkOwnerActions(store, [id], null, 's1').actions).toHaveLength(1);
    expect(receipt(store, id)).toBe('Delivering');
    live = liveMap(SITTING);
    expect((await listening).brought).toEqual([[id, 's1']]);
  });
});

// What the receipt under the owner's last words says in the UI.
function receipt(store: Store, id: string): string | null {
  const { events, sessions } = getTicketDetail(store, id, NO_LIVE);
  const last = events.findLast((event) => event.author === 'user' && event.kind === 'comment');
  const delivery = last ? deliveries(events, sessions).get(last.id) : undefined;
  return delivery ? (delivery.pending ? 'Delivering' : 'Delivered') : null;
}

// A ticket in doing for the session s1, which listens on it.
function ticketOfS1(store: Store): string {
  const { id } = createTicket(store, { app: 'storm', title: 'Fix the chart' }, USER);
  addEntry(store, id, { kind: 'progress', title: 'On it' }, agent('s1'));
  return id;
}

// A ticket an agent was launched on, as session s1.
async function launched() {
  const store = testStore();
  updateApp(store, 'storm', { paths: [tempDir()] });
  const launcher = fakeLauncher();
  const { id } = createTicket(store, { app: 'storm', title: 'Fix the chart' }, USER);
  await launchAgent(store, launcher, id, { model: 'claude-opus-5-5', effort: 'high' }, () => NO_LIVE);
  return { store, launcher, id };
}

// The agent asks the owner to deploy, and he answers with his words, as the UI does: a comment, then the request
// handled at the same time.
function answerRequest(store: Store, id: string, words: string): void {
  const request = addEntry(store, id, { kind: 'request', title: 'Deploy the server' }, agent('s1'));
  const answer = addEntry(store, id, { kind: 'comment', title: words }, USER);
  handleRequest(store, request.id, USER, '', null, answer.createdAt);
}

// What the claim of s1 prints, and the words it hands to the server, within `lifeMs`. The server brings them when
// `bringing`.
async function listenFor(store: Store, id: string, live: () => LiveMap, bringing: boolean, lifeMs = 200) {
  const printed: string[] = [];
  const brought: string[][] = [];
  const listener: Listener = {
    ...QUICK_LISTENER,
    lifeMs,
    say: async (text) => {
      printed.push(text);
    },
    liveSessions: live,
    bring: async (ticketId, sessionId) => {
      brought.push([ticketId, sessionId]);
      return bringing;
    },
  };
  const listening = { since: nowIso(), heard: checkOwnerActions(store, [id], null, 's1'), timeoutMs: lifeMs };
  await listen(store, [id], agent('s1'), listening, listener);
  return { printed, brought };
}

// A transcript where the session sent a command to the background, still running.
function runsInBackground(projectsDir: string, sessionId: string, cwd: string, command: string): void {
  const path = transcriptPath(projectsDir, sessionId, cwd);
  mkdirSync(join(path, '..'), { recursive: true });
  const at = new Date().toISOString();
  const call = { type: 'tool_use', id: 'tu1', name: 'Bash', input: { command, run_in_background: true } };
  const lines = [
    { type: 'assistant', timestamp: at, cwd, message: { content: [call] } },
    {
      type: 'user',
      timestamp: at,
      toolUseResult: { backgroundTaskId: 'task1' },
      message: { content: [{ type: 'tool_result', tool_use_id: 'tu1' }] },
    },
  ];
  writeFileSync(path, lines.map((line) => JSON.stringify(line)).join('\n') + '\n');
}
