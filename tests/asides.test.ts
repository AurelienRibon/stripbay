import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeAsides } from '../src/claude/aside';
import { asidePrompt } from '../src/core/aside-prompt';
import { askAgain, askAside, pendingAsides, setAsideAnswer, setAsideError, type AsideBrief } from '../src/core/asides';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import type { Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { checkOwnerActions } from '../src/core/owner-actions';
import { seenEventId } from '../src/core/sessions';
import { formatTicketDetail } from '../src/core/ticket-text';
import { createTicket, getTicket, getTicketDetail, listTickets } from '../src/core/tickets';
import type { JournalPage, LiveSession, TicketDetail, TicketEvent } from '../src/core/types';
import { startServer, type RunningServer } from '../src/server/main';
import { agent, linkScript, NO_LIVE, tempDir, testStore } from './helpers';

const FIRST = agent('first-session');
const LAST = agent('last-session');

describe('a side question', () => {
  test('asks the session that worked on the ticket last, and leaves the ticket as it is', () => {
    const store = testStore();
    const id = inReview(store);
    const before = getTicket(store, id);

    const asked = askAside(store, id, { title: 'Why no entry animation?', body: 'On the second visit.' });
    expect(asked).toMatchObject({
      kind: 'aside',
      author: 'user',
      title: 'Why no entry animation?',
      body: 'On the second visit.',
      aside: { sessionId: LAST.sessionId, answer: null, error: null, asking: true },
    });
    expect(getTicket(store, id).status).toBe(before.status);
    expect(pendingAsides(store)).toEqual([
      {
        eventId: asked.id,
        ticketId: id,
        sessionId: LAST.sessionId,
        cwd: LAST.cwd,
        question: 'Why no entry animation?\n\nOn the second visit.',
        earlier: [],
      },
    ]);
  });

  test('needs words, and a session to ask', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Nobody worked on it' }, USER);
    expect(() => askAside(store, id, { title: 'Anyone?' })).toThrow(`${id} has no agent to ask`);
    expect(() => askAside(store, inReview(store), { title: '  ' })).toThrow('Question');
    expect(() => addEntry(store, id, { kind: 'aside', title: 'From the CLI' }, USER)).toThrow('side question');
  });

  test('keeps its answer, and gives it to the questions that follow on the ticket', () => {
    const store = testStore();
    const id = inReview(store);
    const first = askAside(store, id, { title: 'Why no entry animation?' });
    setAsideAnswer(store, first.id, 'It replayed on every tab switch.');
    expect(pendingAsides(store)).toEqual([]);
    expect(eventOf(store, id, first.id).aside).toEqual({
      sessionId: LAST.sessionId,
      answer: 'It replayed on every tab switch.',
      error: null,
      asking: false,
    });

    askAside(store, inReview(store), { title: 'On another ticket' });
    const second = askAside(store, id, { title: 'And on Android?' });
    expect(pendingAsides(store).find((aside) => aside.eventId === second.id)?.earlier).toEqual([
      { question: 'Why no entry animation?', answer: 'It replayed on every tab switch.' },
    ]);
  });

  test('that got no answer says why, and is asked again', () => {
    const store = testStore();
    const id = inReview(store);
    const asked = askAside(store, id, { title: 'Why no entry animation?' });
    setAsideError(store, asked.id, 'Claude Code: API Error: 529');
    expect(eventOf(store, id, asked.id).aside).toMatchObject({ error: 'Claude Code: API Error: 529', asking: false });
    expect(pendingAsides(store)).toEqual([]);

    expect(askAgain(store, asked.id).aside).toMatchObject({ error: null, asking: true });
    expect(pendingAsides(store).map((aside) => aside.eventId)).toEqual([asked.id]);
    setAsideAnswer(store, asked.id, 'It replayed.');
    expect(() => askAgain(store, asked.id)).toThrow('has its answer already');
    const comment = addEntry(store, id, { kind: 'comment', title: 'A comment' }, USER);
    expect(() => askAgain(store, comment.id)).toThrow('is no side question');
  });

  test('tells the agent of the ticket nothing: no action of the owner, nothing it has to read', () => {
    const store = testStore();
    const id = inReview(store);
    const told = checkOwnerActions(store, [id], null, LAST.sessionId);
    const seen = seenEventId(store, id, LAST.sessionId);

    const asked = askAside(store, id, { title: 'Why no entry animation?' });
    setAsideAnswer(store, asked.id, 'It replayed.');
    expect(checkOwnerActions(store, [id], told.since, LAST.sessionId)).toMatchObject({ actions: [], unsettled: false });
    expect(checkOwnerActions(store, [id], null, LAST.sessionId).actions).toEqual([]);
    expect(seenEventId(store, id, LAST.sessionId)).toBe(seen);

    addEntry(store, id, { kind: 'comment', title: 'Ship it on Monday' }, USER);
    const next = checkOwnerActions(store, [id], told.since, LAST.sessionId);
    expect(next.actions.map((action) => [action.kind, action.comment?.title])).toEqual([
      ['comment', 'Ship it on Monday'],
    ]);
  });

  test('is not the last entry of the work in the lists', () => {
    const store = testStore();
    const id = inReview(store);
    askAside(store, id, { title: 'Why no entry animation?' });
    expect(listTickets(store, { app: 'storm' }, NO_LIVE)[0]?.lastEvent).toMatchObject({ kind: 'summary' });
  });

  test('reads with its answer in the text of the ticket, as an exchange no session was told of', () => {
    const store = testStore();
    const id = inReview(store);
    const asked = askAside(store, id, { title: 'Why no entry animation?' });
    expect(textOf(store, id)).toContain(`Being answered on the side by a copy of the session last-ses.`);
    setAsideError(store, asked.id, 'Claude Code: API Error: 529');
    expect(textOf(store, id)).toContain('Not answered: Claude Code: API Error: 529');
    setAsideAnswer(store, asked.id, '# Short\n\nIt replayed on every tab switch.');
    const text = textOf(store, id);
    expect(text).toContain('side question (user) Why no entry animation?');
    expect(text).toContain(
      'Answered on the side by a copy of the session last-ses. No session was told of this exchange, and it asks ' +
        'for nothing:\n\n#### Short\n\nIt replayed on every tab switch.',
    );
  });
});

describe('the prompt of a side question', () => {
  const BRIEF: AsideBrief = {
    ticketId: 'STORM-3',
    sessionId: LAST.sessionId,
    cwd: '/tmp',
    question: 'And on Android?',
    earlier: [],
  };

  test('tells the copy what it is, and ends on the question', () => {
    const prompt = asidePrompt(BRIEF);
    expect(prompt).toStartWith('Side question from the owner of STORM-3');
    expect(prompt).toContain('Call no tool: every call is refused here');
    expect(prompt).toContain('is true of this copy only: nothing changed for the session');
    expect(prompt).not.toContain('Asked on the side before');
    expect(prompt).toEndWith('The question:\n\nAnd on Android?');
  });

  test('carries the exchanges before it, so that a follow-up reads', () => {
    const earlier = [{ question: 'Why no entry animation?', answer: 'It replayed.' }];
    expect(asidePrompt({ ...BRIEF, earlier })).toContain(
      'The session saw none of it:\n\nQuestion: Why no entry animation?\n\nAnswer: It replayed.\n\nThe question:',
    );
  });
});

describe('answering a side question with Claude Code', () => {
  const previous = { claude: process.env.STRIPBAY_CLAUDE, config: process.env.CLAUDE_CONFIG_DIR };
  afterEach(() => {
    restore('STRIPBAY_CLAUDE', previous.claude);
    restore('CLAUDE_CONFIG_DIR', previous.config);
  });
  const BRIEF: AsideBrief = {
    ticketId: 'STORM-3',
    sessionId: 'asked-session',
    cwd: '/gone/with/its/worktree',
    question: 'And on Android?',
    earlier: [],
  };

  test('forks the session under an id of its own, with none of the settings around it, and keeps nothing of it', async () => {
    const dir = fakeClaude(result('  Checked on a Pixel 7.\n'));
    expect(await claudeAsides()(BRIEF, 'copy-id')).toBe('Checked on a Pixel 7.');
    const args = readFileSync(join(dir, 'args'), 'utf8').split('\n');
    expect(args.slice(0, 4)).toEqual(['-p', '--output-format', 'stream-json', '--verbose']);
    expect(after(args, '--resume')).toBe('asked-session');
    expect(after(args, '--session-id')).toBe('copy-id');
    expect(args).toContain('--fork-session');
    expect(args).toContain('--no-session-persistence');
    expect(after(args, '--setting-sources')).toBe('');
    expect(args).toContain('--strict-mcp-config');
    expect(after(args, '--permission-mode')).toBe('dontAsk');
    expect(JSON.parse(after(args, '--settings'))).toMatchObject({ crossSessionInbound: 'refuse' });
    const env = readFileSync(join(dir, 'env'), 'utf8').split('\n');
    expect(env).toContain('CLAUDE_CODE_DISABLE_ADVISOR_TOOL=1');
    expect(env).toContain('DISABLE_AUTO_COMPACT=1');
    expect(env.some((line) => line.startsWith('CLAUDE_CODE_PROMPT_CACHE_TTL'))).toBe(false);
    expect(after(args, '--effort')).toBe('medium');
    expect(args).not.toContain('--model');
    expect(readFileSync(join(dir, 'stdin'), 'utf8')).toBe(asidePrompt(BRIEF));
  });

  test('keeps the tools of the session in its request, to read its cache, and has a hook refuse each call', async () => {
    const dir = fakeClaude(result('Yes.'));
    await claudeAsides()(BRIEF, 'copy-id');
    const args = readFileSync(join(dir, 'args'), 'utf8').split('\n');
    expect(args).not.toContain('--tools');
    expect(args).not.toContain('--disallowedTools');
    const { hooks } = JSON.parse(after(args, '--settings'));
    expect(hooks.PreToolUse).toHaveLength(1);
    expect(hooks.PreToolUse[0].matcher).toBe('*');
    const refusal = Bun.spawnSync(['sh', '-c', hooks.PreToolUse[0].hooks[0].command]);
    expect(refusal.exitCode).toBe(2);
    expect(refusal.stderr.toString()).toContain('A side question takes no tool');
  });

  test('gives the answer of a copy whose calls were all refused, and none when a call went through', async () => {
    const call = (id: string, name: string) => ({ type: 'tool_use', id, name, input: {} });
    const answered = (id: string, content: string) => ({ type: 'tool_result', tool_use_id: id, content });
    const turns = (...content: object[]) =>
      [
        JSON.stringify({ type: 'assistant', message: { content: content.filter((block) => 'name' in block) } }),
        JSON.stringify({ type: 'user', message: { content: content.filter((block) => 'tool_use_id' in block) } }),
        result('It replayed.'),
      ].join('\n');
    const refused =
      'PreToolUse:Read hook error: A side question takes no tool: answer from what the conversation holds';

    fakeClaude(turns(call('t1', 'Read'), answered('t1', refused)));
    expect(await claudeAsides()(BRIEF, 'copy-id')).toBe('It replayed.');

    fakeClaude(
      turns(call('t1', 'Read'), answered('t1', refused), call('t2', 'Bash'), answered('t2', 'On branch main')),
    );
    await expect(claudeAsides()(BRIEF, 'copy-id')).rejects.toThrow(
      'The copy called Bash and nothing refused it: its answer is not given',
    );
  });

  test('writes its question to the cache for five minutes while the session keeps the conversation there', async () => {
    const config = tempDir();
    const project = join(config, 'projects', '-repo');
    mkdirSync(project, { recursive: true });
    const transcript = join(project, 'asked-session.jsonl');
    writeFileSync(transcript, '');
    process.env.CLAUDE_CONFIG_DIR = config;
    const dir = fakeClaude(result('Yes.'));
    const envOf = () => readFileSync(join(dir, 'env'), 'utf8').split('\n');

    await claudeAsides()({ ...BRIEF, cwd: '/repo' }, 'copy-id');
    expect(envOf()).toContain('CLAUDE_CODE_PROMPT_CACHE_TTL=5m');

    const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000);
    utimesSync(transcript, twoHoursAgo, twoHoursAgo);
    await claudeAsides()({ ...BRIEF, cwd: '/repo' }, 'copy-id');
    expect(envOf().some((line) => line.startsWith('CLAUDE_CODE_PROMPT_CACHE_TTL'))).toBe(false);
  });

  test('thinks with the model of the session', async () => {
    const config = tempDir();
    const project = join(config, 'projects', '-repo');
    mkdirSync(project, { recursive: true });
    const turn = { type: 'assistant', cwd: '/repo', message: { model: 'claude-opus-5-5', content: [] } };
    writeFileSync(join(project, 'asked-session.jsonl'), `${JSON.stringify(turn)}\n`);
    process.env.CLAUDE_CONFIG_DIR = config;
    const dir = fakeClaude(result('Yes.'));
    await claudeAsides()({ ...BRIEF, cwd: '/repo' }, 'copy-id');
    expect(after(readFileSync(join(dir, 'args'), 'utf8').split('\n'), '--model')).toBe('claude-opus-5-5');
  });

  test("fails with Claude Code's own words, or when nothing was written", async () => {
    const failed = { type: 'result', subtype: 'error_during_execution', is_error: true };
    fakeClaude(JSON.stringify({ ...failed, errors: ['No conversation found with session ID: asked-session'] }));
    await expect(claudeAsides()(BRIEF, 'copy-id')).rejects.toThrow(
      'Claude Code: No conversation found with session ID: asked-session',
    );
    fakeClaude(result('  '));
    await expect(claudeAsides()(BRIEF, 'copy-id')).rejects.toThrow('nothing written');
  });
});

describe('side questions over HTTP', () => {
  let store: Store;
  let server: RunningServer;
  let base: string;
  let answer: (brief: AsideBrief, copyId: string) => Promise<string>;
  const asked: AsideBrief[] = [];

  beforeAll(() => {
    store = testStore();
    server = startServer({
      store,
      port: 0,
      webDist: tempDir(),
      asides: (brief, copyId) => {
        asked.push(brief);
        return answer(brief, copyId);
      },
      changesEveryMs: 10,
      liveCacheMs: 0,
    });
    base = `http://127.0.0.1:${server.port}`;
  });
  afterAll(() => server.stop());

  test('are answered in the background by a copy of the session, the answer joining the timeline', async () => {
    const id = inReview(store);
    answer = async (brief) => `Answer to: ${brief.question}`;
    const event = await api<TicketEvent>('POST', `/api/tickets/${id}/asides`, { title: 'Why?', body: 'Tell me.' });
    expect(event).toMatchObject({ kind: 'aside', title: 'Why?', aside: { asking: true } });

    const ticket = await waitForTicket(id, (now) => now.events.at(-1)?.aside?.asking === false);
    expect(ticket.events.at(-1)?.aside).toMatchObject({ answer: 'Answer to: Why?\n\nTell me.', error: null });
    expect(ticket.status).toBe('review');
    expect(asked.at(-1)).toMatchObject({ ticketId: id, sessionId: LAST.sessionId });

    expect((await post(`/api/tickets/${id}/asides`, { title: '' })).status).toBe(400);
    expect((await post(`/api/asides/${event.id}/ask`)).status).toBe(409);
  });

  test('say why no answer came, journal it, and are asked again', async () => {
    const id = inReview(store);
    answer = async () => {
      throw new Error('Claude Code: API Error: 529');
    };
    const event = await api<TicketEvent>('POST', `/api/tickets/${id}/asides`, { title: 'Why?' });
    const failed = await waitForTicket(id, (now) => now.events.at(-1)?.aside?.asking === false);
    expect(failed.events.at(-1)?.aside).toMatchObject({ answer: null, error: 'Claude Code: API Error: 529' });
    const journal = await api<JournalPage>('GET', '/api/journal');
    expect(journal.entries.find((entry) => entry.ticketId === id)).toMatchObject({
      source: 'agents',
      kind: 'problem',
      title: `Side question on ${id} not answered`,
    });

    answer = async () => 'Because.';
    expect(await api<TicketEvent>('POST', `/api/asides/${event.id}/ask`)).toMatchObject({ aside: { asking: true } });
    const answered = await waitForTicket(id, (now) => now.events.at(-1)?.aside?.answer !== null);
    expect(answered.events.at(-1)?.aside).toMatchObject({ answer: 'Because.', error: null, asking: false });
  });

  test('keep the copy that answers out of the running sessions', async () => {
    const id = inReview(store);
    const previous = process.env.CLAUDE_CONFIG_DIR;
    const config = tempDir();
    mkdirSync(join(config, 'sessions'));
    const running = (name: string, sessionId: string) =>
      writeFileSync(join(config, 'sessions', `${name}.json`), JSON.stringify({ pid: process.pid, sessionId }));
    running('agent', 'an-agent');
    process.env.CLAUDE_CONFIG_DIR = config;
    const done = Promise.withResolvers<string>();
    const started = Promise.withResolvers<void>();
    answer = (_brief, copyId) => {
      running('copy', copyId);
      started.resolve();
      return done.promise;
    };
    const liveIds = async () => {
      await Bun.sleep(5); // past the read before it
      return (await api<LiveSession[]>('GET', '/api/live-sessions')).map((session) => session.sessionId);
    };
    try {
      await api<TicketEvent>('POST', `/api/tickets/${id}/asides`, { title: 'Why?' });
      await started.promise;
      expect(await liveIds()).toEqual(['an-agent']);
      // Its answer given, the copy is a session like another, should Claude Code still report it.
      done.resolve('Because.');
      await waitForTicket(id, (now) => now.events.at(-1)?.aside?.asking === false);
      expect(await liveIds()).toHaveLength(2);
    } finally {
      done.resolve('Because.');
      await waitForTicket(id, (now) => now.events.at(-1)?.aside?.asking === false);
      restore('CLAUDE_CONFIG_DIR', previous);
    }
  });

  async function waitForTicket(id: string, done: (ticket: TicketDetail) => boolean): Promise<TicketDetail> {
    for (let attempt = 0; attempt < 200; attempt++) {
      const ticket = await api<TicketDetail>('GET', `/api/tickets/${id}`);
      if (done(ticket)) return ticket;
      await Bun.sleep(10);
    }
    throw new Error(`Ticket ${id} did not change in time`);
  }

  function post(path: string, body?: object): Promise<Response> {
    return fetch(`${base}${path}`, { method: 'POST', body: body && JSON.stringify(body) });
  }

  async function api<T>(method: string, path: string, body?: object): Promise<T> {
    const response = await fetch(`${base}${path}`, { method, body: body && JSON.stringify(body) });
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    return JSON.parse(await response.text());
  }
});

describe('a server without an agent to ask', () => {
  test('takes no side question', async () => {
    const store = testStore();
    const id = inReview(store);
    const server = startServer({ store, port: 0, webDist: tempDir() });
    try {
      const refused = await fetch(`http://127.0.0.1:${server.port}/api/tickets/${id}/asides`, {
        method: 'POST',
        body: JSON.stringify({ title: 'Why?' }),
      });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({ error: 'This server runs no agent to ask' });
      expect(pendingAsides(store)).toEqual([]);
    } finally {
      server.stop();
    }
  });
});

// A ticket two sessions worked on, the last one handing it over for review.
function inReview(store: Store): string {
  const { id } = createTicket(store, { app: 'storm', title: 'The chart flickers' }, USER);
  claimTicket(store, id, FIRST, NO_LIVE);
  addEntry(store, id, { kind: 'progress', title: 'Reproduced' }, FIRST);
  store.db.run(`UPDATE sessions SET last_seen_at = '2026-01-01T00:00:00Z' WHERE session_id = ?`, [FIRST.sessionId]);
  claimTicket(store, id, LAST, NO_LIVE);
  addEntry(store, id, { kind: 'summary', title: 'Fixed' }, LAST);
  return id;
}

function eventOf(store: Store, ticketId: string, eventId: number): TicketEvent {
  const event = getTicketDetail(store, ticketId, NO_LIVE).events.find(({ id }) => id === eventId);
  if (!event) throw new Error(`No event ${eventId} on ${ticketId}`);
  return event;
}

function textOf(store: Store, ticketId: string): string {
  return formatTicketDetail(getTicketDetail(store, ticketId, NO_LIVE), store.home, 'all');
}

function result(answer: string): string {
  return JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: answer });
}

function after(args: string[], option: string): string {
  return args[args.indexOf(option) + 1] ?? '';
}

function fakeClaude(output: string): string {
  const dir = tempDir();
  writeFileSync(join(dir, 'output'), output);
  linkScript(join(dir, 'claude'), CLAUDE);
  process.env.STRIPBAY_CLAUDE = join(dir, 'claude');
  return dir;
}

const CLAUDE = `#!/bin/sh
dir="\${0%/*}"
printf '%s\\n' "$@" > "$dir/args"
env > "$dir/env"
cat > "$dir/stdin"
cat "$dir/output"
`;

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
