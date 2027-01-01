import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { request } from 'node:http';
import { updateApp } from '../src/core/apps';
import { USER } from '../src/core/context';
import { nowIso, openStore, writeTx, type Store } from '../src/core/db';
import { listJournal, recordJournal } from '../src/core/stripbay-journal';
import type { CallExplainer } from '../src/core/explain';
import { addEntry } from '../src/core/journal';
import { recordLocalDelivery } from '../src/core/local-merges';
import { checkOwnerActions } from '../src/core/owner-actions';
import { linkPr } from '../src/core/prs';
import type { TicketDraft, TicketRewriter } from '../src/core/rewrite';
import type {
  App,
  AppWithCounts,
  EventBrief,
  JournalPage,
  OwnerMove,
  Pin,
  PrBrief,
  TicketBrief,
  TicketDetail,
  TicketEvent,
  TicketSummary,
} from '../src/core/types';
import { startServer, type RunningServer } from '../src/server/main';
import { headOf } from '../src/update/checkout';
import { agent, fakeLauncher, fakePrHost, runCli, tempDir, testStore } from './helpers';
import { commit, git, push, repos } from './repos';

const prHost = fakePrHost();
const launcher = fakeLauncher();
const revealed: string[] = []; // the files the server showed in the Finder
let store: Store;
let cli: Store; // a connection of its own, as a CLI process has: the server finds its writes the same way
let webDist: string;
let server: RunningServer;
let base: string;

beforeAll(() => {
  store = testStore();
  cli = openStore(store.home);
  webDist = tempDir();
  mkdirSync(join(webDist, 'assets'));
  writeFileSync(join(webDist, 'index.html'), '<div id="app"></div>');
  writeFileSync(join(webDist, 'assets', 'app.js'), 'console.log(1)');
  server = startServer({
    store,
    port: 0,
    webDist,
    rewriter: fakeRewriter,
    explainer: fakeExplainer,
    prHost,
    launcher,
    namer: async () => 'for-an-agent',
    finder: { reveal: async (path) => void revealed.push(path) },
    changesEveryMs: 10,
  });
  base = `http://127.0.0.1:${server.port}`;
});

afterAll(() => server.stop());

describe('HTTP API', () => {
  test('creates, reads, patches and deletes tickets', async () => {
    const created = await api<TicketDetail>('POST', '/api/tickets', {
      app: 'STORM',
      title: 'From the UI',
      tags: ['ui'],
    });
    expect(created).toMatchObject({ id: 'STORM-1', status: 'todo', createdBy: 'user', tags: ['ui'] });
    expect(created.events.map((event) => event.title)).toEqual(['Created']);

    const patched = await api<TicketDetail>('PATCH', '/api/tickets/storm-1', { status: 'done', priority: 'urgent' });
    expect(patched).toMatchObject({ status: 'done', priority: 'urgent' });
    expect(patched.closedAt).not.toBeNull();

    const open = await api<TicketSummary[]>('GET', '/api/tickets?app=storm&open=1');
    expect(open).toEqual([]);
    const done = await api<TicketSummary[]>('GET', '/api/tickets?status=done,dropped');
    expect(done.map((ticket) => ticket.id)).toEqual(['STORM-1']);
    const closedSince = (time: string) =>
      api<TicketSummary[]>('GET', `/api/tickets?closed-since=${encodeURIComponent(time)}`);
    expect((await closedSince(patched.createdAt)).map((ticket) => ticket.id)).toEqual(['STORM-1']);
    expect(await closedSince(new Date(Date.now() + 60_000).toISOString())).toEqual([]);

    const apps = await api<AppWithCounts[]>('GET', '/api/apps');
    expect(apps[0]?.counts.done).toBe(1);

    expect(await api('DELETE', '/api/tickets/STORM-1')).toEqual({ ok: true });
    const gone = await fetch(`${base}/api/tickets/STORM-1`);
    expect(gone.status).toBe(404);
    expect(await gone.json()).toEqual({ error: 'Ticket STORM-1 not found' });
  });

  test('briefs a ticket for the tooltip of its id', async () => {
    const created = await api<TicketDetail>('POST', '/api/tickets', { app: 'STORM', title: 'Hovered', type: 'bug' });
    expect(await api<TicketBrief>('GET', `/api/tickets/${created.id.toLowerCase()}/brief`)).toEqual({
      id: created.id,
      type: 'bug',
      status: 'todo',
      priority: 'normal',
      title: 'Hovered',
    });
    await api('DELETE', `/api/tickets/${created.id}`);
    expect((await fetch(`${base}/api/tickets/${created.id}/brief`)).status).toBe(404);
  });

  test('briefs the tickets of an app, newest first, to complete an id being typed', async () => {
    await api('POST', '/api/apps', { key: 'ids', name: 'Ids', prefix: 'IDS' });
    await api('POST', '/api/tickets', { app: 'ids', title: 'Older', type: 'chore', priority: 'low' });
    await api('POST', '/api/tickets', { app: 'ids', title: 'Newer', type: 'bug', priority: 'high' });
    await api('PATCH', '/api/tickets/IDS-1', { status: 'done' });
    expect(await api<TicketBrief[]>('GET', '/api/apps/ids/briefs')).toEqual([
      { id: 'IDS-2', type: 'bug', status: 'todo', priority: 'high', title: 'Newer' },
      { id: 'IDS-1', type: 'chore', status: 'done', priority: 'low', title: 'Older' },
    ]);
    expect((await fetch(`${base}/api/apps/nope/briefs`)).status).toBe(404);
    await api('DELETE', '/api/tickets/IDS-1');
    await api('DELETE', '/api/tickets/IDS-2');
    await api('DELETE', '/api/apps/ids');
  });

  test('edits the instructions for the agents of an app, and rejects ones that are no text', async () => {
    await api('POST', '/api/apps', { key: 'rules', name: 'Rules', prefix: 'RUL', agentInstructions: 'Use bun.' });
    const patch = { agentInstructions: 'You may deploy staging.' };
    expect(await api<App>('PATCH', '/api/apps/rules', patch)).toMatchObject(patch);
    const malformed = await fetch(`${base}/api/apps/rules`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agentInstructions: ['You may deploy staging.'] }),
    });
    expect(malformed.status).toBe(400);
    await api('DELETE', '/api/apps/rules');
  });

  test('briefs an event for the tooltip of its id', async () => {
    const created = await api<TicketDetail>('POST', '/api/tickets', { app: 'STORM', title: 'Hovered' });
    const comment = await api<TicketEvent>('POST', `/api/tickets/${created.id}/events`, {
      kind: 'comment',
      title: 'Same card style',
    });
    expect(await api<EventBrief>('GET', `/api/events/e${comment.id}/brief`)).toEqual({
      id: comment.id,
      ticketId: created.id,
      kind: 'comment',
      author: 'user',
      title: 'Same card style',
      createdAt: comment.createdAt,
    });
    expect((await fetch(`${base}/api/events/99999/brief`)).status).toBe(404);
    expect((await fetch(`${base}/api/events/nope/brief`)).status).toBe(400);
  });

  test('briefs any pull request for the tooltip of its link, from GitHub', async () => {
    const url = 'https://github.com/acme/storm/pull/77';
    prHost.set(url, { title: 'Not linked to any ticket', state: 'draft', checks: 'failing' });
    const brief = await api<PrBrief>('GET', `/api/prs/brief?url=${encodeURIComponent(`${url}/files`)}`);
    expect(brief).toMatchObject({ url, repo: 'acme/storm', number: 77, title: 'Not linked to any ticket' });
    expect(brief).toMatchObject({ state: 'draft', checks: 'failing', author: 'octocat' });

    const missing = await fetch(`${base}/api/prs/brief?url=${encodeURIComponent(`${url}0`)}`);
    expect(missing.status).toBe(502);
    expect(await missing.json()).toEqual({ error: `no pull requests found for ${url}0` });
    expect((await fetch(`${base}/api/prs/brief?url=nope`)).status).toBe(400);
    expect((await fetch(`${base}/api/prs/brief`)).status).toBe(400);
  });

  test('rewrites a new ticket after answering', async () => {
    const typed = 'the chart glitches when i switch tabs on my phone, fix it';
    const created = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: typed });
    expect(created).toMatchObject({ title: typed, body: '' });

    const rewritten = await waitForTicket(created.id, (ticket) => ticket.title !== typed);
    expect(rewritten).toMatchObject({ title: 'Short title', body: `About STORM: ${typed}` });
    expect(rewritten).toMatchObject({ type: 'bug', priority: 'high' }); // left out of the request: picked by the model
    expect(rewritten.events.at(-1)).toMatchObject({ kind: 'system', author: 'user', body: typed });

    const lines = { app: 'storm', title: 'chart glitch', body: 'only on phones', type: 'chore', priority: 'low' };
    const several = await api<TicketDetail>('POST', '/api/tickets', lines);
    const whole = await waitForTicket(several.id, (ticket) => ticket.title !== lines.title);
    expect(whole.body).toBe('About STORM, a chore: chart glitch\nonly on phones');
    expect(whole).toMatchObject({ type: 'chore', priority: 'low' });
    expect(whole.events.at(-1)?.body).toBe('chart glitch\nonly on phones');

    const kept = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Left as written' });
    const failing = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'boom' });
    await waitForRewrite(kept.id);
    await waitForRewrite(failing.id);
    expect((await api<TicketDetail>('GET', `/api/tickets/${kept.id}`)).title).toBe('Left as written');
    expect((await api<TicketDetail>('GET', `/api/tickets/${failing.id}`)).title).toBe('boom');
  });

  test('tags a new ticket with the tags of its app the model picks, unless it has some', async () => {
    const picked = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'the charts are slow' });
    expect((await waitForTicket(picked.id, (ticket) => ticket.tags.length > 0)).tags).toEqual(['charts']);

    const typed = { app: 'storm', title: 'the charts are slow', tags: ['ui'] };
    const chosen = await api<TicketDetail>('POST', '/api/tickets', typed);
    await waitForRewrite(chosen.id);
    expect((await api<TicketDetail>('GET', `/api/tickets/${chosen.id}`)).tags).toEqual(['ui']);
  });

  test('offers the model the prefixes of every app, to fix the ticket ids dictated without their hyphen', async () => {
    await api('POST', '/api/apps', { key: 'sections', name: 'Sections', prefix: 'SEC' });
    const typed = 'same crash as storm 4 and sec 12, seen 3 times';
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: typed });
    const rewritten = await waitForTicket(id, (ticket) => ticket.title !== typed);
    expect(rewritten.body).toBe('About STORM: same crash as STORM-4 and SEC-12, seen 3 times');
    await api('DELETE', '/api/apps/sections');
  });

  test('renames the tags of an app on its tickets, and refuses the others', async () => {
    await api('POST', '/api/apps', { key: 'sections', name: 'Sections', prefix: 'SEC', tags: ['ingest', 'pitch'] });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'sec', title: 'T', tags: ['ingest'] });
    const app = await api<App>('PATCH', '/api/apps/sections', { tags: [{ name: 'intake', from: 'ingest' }] });
    expect(app.tags.map((tag) => tag.name)).toEqual(['intake']);
    expect((await api<TicketDetail>('GET', `/api/tickets/${id}`)).tags).toEqual(['intake']);

    const refused = await fetch(`${base}/api/tickets/${id}`, { method: 'PATCH', body: '{"tags":["pitch"]}' });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: 'Unknown tag "pitch" for sections, its tags: intake' });
    await api('DELETE', `/api/tickets/${id}`);
    await api('DELETE', '/api/apps/sections');
  });

  test('rewrites a ticket an agent added with the CLI, as written by the agent', async () => {
    const written = 'export the journal of a ticket as markdown, with its artifacts linked';
    const { stdout } = await runCli(store.home, ['add', 'storm', written, '-t', 'feature'], { sessionId: 'agent-1' });
    const id = /Created (\S+)/.exec(stdout)?.[1] ?? '';
    const rewritten = await waitForTicket(id, (ticket) => ticket.title !== written);
    expect(rewritten).toMatchObject({ title: 'Short title', type: 'feature', priority: 'high' });
    expect(rewritten.body).toBe(`About STORM, a feature, by agent: ${written}`);
    expect(rewritten.events.at(-1)).toMatchObject({ kind: 'system', author: 'stripbay', body: written });
  }, 15_000);

  test('lists a new ticket as rewriting until the model answers', async () => {
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: SLOW });
    const listed = async () => (await api<TicketSummary[]>('GET', '/api/tickets?app=storm')).find((t) => t.id === id);
    expect((await listed())?.rewriting).toBe(true);
    releaseSlow();
    await waitForTicket(id, (ticket) => ticket.title !== SLOW);
    expect((await listed())?.rewriting).toBe(false);
  });

  test('keeps the screenshots sent with a new ticket', async () => {
    const form = new FormData();
    form.set('ticket', JSON.stringify({ app: 'storm', title: 'Chart glitch', type: 'bug' }));
    form.append('files', new File(['png bytes'], 'Screenshot 1.png', { type: 'image/png' }));
    const response = await fetch(`${base}/api/tickets`, { method: 'POST', body: form });
    expect(response.status).toBe(201);
    const ticket: TicketDetail = JSON.parse(await response.text());
    expect(ticket).toMatchObject({ title: 'Chart glitch', type: 'bug' });
    const [created] = ticket.events;
    expect(created).toMatchObject({ kind: 'system', title: 'Created' });
    expect(created?.artifacts).toMatchObject([{ kind: 'image', name: 'Screenshot 1.png', size: 9 }]);
    expect(await (await fetch(`${base}${created?.artifacts[0]?.url}`)).text()).toBe('png bytes');

    form.set('ticket', 'not json');
    expect((await fetch(`${base}/api/tickets`, { method: 'POST', body: form })).status).toBe(400);
  });

  test('shows the model the images pasted with a new ticket, in the formats it reads', async () => {
    const form = new FormData();
    form.set('ticket', JSON.stringify({ app: 'storm', title: 'fix this' }));
    form.append('files', new File(['the error'], 'Screenshot.png', { type: 'image/png' }));
    form.append('files', new File(['<svg/>'], 'Logo.svg', { type: 'image/svg+xml' }));
    const response = await fetch(`${base}/api/tickets`, { method: 'POST', body: form });
    const created: TicketDetail = JSON.parse(await response.text());
    const rewritten = await waitForTicket(created.id, (ticket) => ticket.title !== 'fix this');
    expect(rewritten.body).toBe('About STORM: fix this, over image/png "the error"');
  });

  test('makes a ticket of a screenshot pasted without a word, written from the image alone', async () => {
    const form = new FormData();
    form.set('ticket', JSON.stringify({ app: 'storm', title: '' }));
    form.append('files', new File(['the error'], 'img1.png', { type: 'image/png' }));
    const response = await fetch(`${base}/api/tickets`, { method: 'POST', body: form });
    const created: TicketDetail = JSON.parse(await response.text());
    expect(created.title).toBe('Attached img1.png');
    const rewritten = await waitForTicket(created.id, (ticket) => ticket.title !== created.title);
    expect(rewritten.body).toBe('About STORM: , over image/png "the error"');
  });

  test('deletes an app only when it has no tickets', async () => {
    await api('POST', '/api/apps', { key: 'tmp', name: 'Tmp', prefix: 'TMP' });
    await api('POST', '/api/tickets', { app: 'tmp', title: 'Keeps the app alive' });
    const refused = await fetch(`${base}/api/apps/tmp`, { method: 'DELETE' });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'App "tmp" still has tickets: only an empty app can be deleted' });

    await api('DELETE', '/api/tickets/TMP-1');
    expect(await api('DELETE', '/api/apps/tmp')).toEqual({ ok: true });
    const apps = await api<AppWithCounts[]>('GET', '/api/apps');
    expect(apps.map((app) => app.key)).toEqual(['storm']);
    expect((await fetch(`${base}/api/apps/tmp`, { method: 'DELETE' })).status).toBe(404);
  });

  test('moves a ticket created in the wrong app', async () => {
    await api('POST', '/api/apps', { key: 'here', name: 'Here', prefix: 'HERE' });
    await api('POST', '/api/apps', { key: 'there', name: 'There', prefix: 'THERE' });
    await api('POST', '/api/tickets', { app: 'here', title: 'Wrong app' });
    const moved = await api<TicketDetail>('POST', '/api/tickets/HERE-1/move', { app: 'there' });
    expect(moved).toMatchObject({ id: 'THERE-1', app: 'there', title: 'Wrong app' });
    expect(moved.events.map((event) => event.title)).toContain('Moved from HERE-1 (Here)');
    const missing = await fetch(`${base}/api/tickets/THERE-1/move`, { method: 'POST', body: '{}' });
    expect(await missing.json()).toEqual({ error: 'Missing "app"' });

    // Moved while the model rewrites it: the rewrite is for the app it moved to.
    await api('POST', '/api/tickets', { app: 'here', title: SLOW_MOVED });
    await api('POST', '/api/tickets/HERE-2/move', { app: 'there' });
    releaseMoved();
    const rewritten = await waitForTicket('THERE-2', (ticket) => ticket.title !== SLOW_MOVED);
    expect(rewritten.body).toStartWith('About There');

    await api('DELETE', '/api/tickets/THERE-1');
    await api('DELETE', '/api/tickets/THERE-2');
    await api('DELETE', '/api/apps/here');
    await api('DELETE', '/api/apps/there');
  });

  test('sets a ticket in review aside as waiting on someone else, counted apart, and takes it back', async () => {
    await api('POST', '/api/apps', { key: 'waits', name: 'Waits', prefix: 'WAITS' });
    await api('POST', '/api/tickets', { app: 'waits', title: 'Reviewed by a colleague' });
    const todo = await fetch(`${base}/api/tickets/WAITS-1/waiting`, { method: 'PUT', body: '{"reason":"Sam"}' });
    expect(todo.status).toBe(409);
    await api('PATCH', '/api/tickets/WAITS-1', { status: 'review' });

    const waiting = await api<TicketDetail>('PUT', '/api/tickets/WAITS-1/waiting', { reason: "Sam's review" });
    expect(waiting).toMatchObject({ status: 'review', waiting: { reason: "Sam's review" } });
    const counted = (await api<AppWithCounts[]>('GET', '/api/apps')).find((app) => app.key === 'waits');
    expect(counted).toMatchObject({ counts: { review: 1 }, waiting: { review: 1, blocked: 0 } });
    const listed = await api<TicketSummary[]>('GET', '/api/tickets?app=waits');
    expect(listed[0]?.waiting?.reason).toBe("Sam's review");

    const back = await api<TicketDetail>('DELETE', '/api/tickets/WAITS-1/waiting');
    expect(back.waiting).toBeNull();
    expect(back.events.map((event) => event.title).slice(-2)).toEqual(["Waiting: Sam's review", 'No longer waiting']);

    await api('DELETE', '/api/tickets/WAITS-1');
    await api('DELETE', '/api/apps/waits');
  });

  test('asks the owner about the call auto mode refused a session, and lets it through once he allowed it', async () => {
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'With a refused call' });
    addEntry(store, id, { kind: 'progress', title: 'Started' }, agent('hooked'));
    const call = { session_id: 'hooked', tool_name: 'Bash', tool_input: { command: 'pm2 restart api' } };
    const post = (path: string, body: object) =>
      fetch(`${base}${path}`, { method: 'POST', body: JSON.stringify(body) });

    expect((await post('/api/hooks/before-call', call)).status).toBe(204);
    const denied = await post('/api/hooks/denied-call', { ...call, reason: '[Remote Shell Writes]' });
    expect(denied.status).toBe(204);
    expect((await post('/api/hooks/denied-call', { hook_event_name: 'PermissionDenied' })).status).toBe(204);
    const { events } = await waitForTicket(id, (ticket) => ticket.events.at(-1)?.denied?.explaining === false);
    const request = events.at(-1);
    expect(request).toMatchObject({ kind: 'request', title: 'Allow the command: pm2 restart api', handled: null });
    expect(request?.denied?.explanation).toMatchObject({
      summary: 'Explains Bash for With a refused call',
      purpose: 'Refused for [Remote Shell Writes]: pm2 restart api',
    });
    expect(events.filter((event) => event.kind === 'request')).toHaveLength(1);

    const unexplained = { ...call, tool_input: { command: 'boom' } };
    await post('/api/hooks/denied-call', unexplained);
    const left = await waitForTicket(id, (ticket) => ticket.events.at(-1)?.denied?.explaining === false);
    expect(left.events.at(-1)).toMatchObject({ title: 'Allow the command: boom', denied: { explanation: null } });
    const journal = await api<JournalPage>('GET', '/api/journal');
    const problem = journal.entries.find((entry) => entry.source === 'explain' && entry.kind === 'problem');
    expect(problem).toMatchObject({ ticketId: id, detail: 'The model is down' });

    const comment = { kind: 'comment', title: '' };
    const wrong = await post(`/api/requests/${request?.id}/handle?verdict=maybe`, comment);
    expect(wrong.status).toBe(400);
    const handled = await api<TicketEvent>('POST', `/api/requests/${request?.id}/handle?verdict=allowed`, comment);
    expect(handled).toMatchObject({ handled: { by: 'user' }, denied: { allowed: true } });
    const after = await api<TicketDetail>('GET', `/api/tickets/${id}`);
    expect(after.events.at(-1)).toMatchObject({
      kind: 'system',
      title: 'Request allowed: Allow the command: pm2 restart api',
    });

    const allowed = await post('/api/hooks/before-call', call);
    expect(await allowed.json()).toMatchObject({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' },
    });
    const other = { ...call, tool_input: { command: 'pm2 delete api' } };
    expect((await post('/api/hooks/before-call', other)).status).toBe(204);
    await api('DELETE', `/api/tickets/${id}`);
  });

  test('handles the request of an agent with the words the owner leaves, never without', async () => {
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'With requests' });
    const worded = addEntry(store, id, { kind: 'request', title: 'Delete the old bucket' }, agent('s1'));
    const silent = addEntry(store, id, { kind: 'request', title: 'Rotate the key' }, agent('s1'));
    const calling = await api<TicketSummary[]>('GET', '/api/tickets?requests=open');
    expect(calling).toMatchObject([{ id, openRequests: 2 }]);

    const comment = { kind: 'comment', title: 'Deleted', body: '0.83 TB freed.' };
    const handled = await api<TicketEvent>('POST', `/api/requests/${worded.id}/handle`, comment);
    expect(handled).toMatchObject({ id: worded.id, handled: { by: 'user' } });
    const mute = await fetch(`${base}/api/requests/${silent.id}/handle`, {
      method: 'POST',
      body: '{"kind":"comment","title":"  "}',
    });
    expect(mute.status).toBe(400);

    const detail = await api<TicketDetail>('GET', `/api/tickets/${id}`);
    expect(detail.events.slice(-2).map((event) => [event.kind, event.title])).toEqual([
      ['comment', 'Deleted'],
      ['system', 'Request handled: Delete the old bucket'],
    ]);
    expect(checkOwnerActions(store, [id], silent.id).actions).toMatchObject([
      { kind: 'handled', comment: { title: 'Deleted', body: '0.83 TB freed.' }, note: 'Delete the old bucket' },
    ]);
    expect(await api<TicketSummary[]>('GET', '/api/tickets?requests=open')).toMatchObject([{ id, openRequests: 1 }]);
    const again = await fetch(`${base}/api/requests/${worded.id}/handle`, {
      method: 'POST',
      body: '{"kind":"comment","title":"Twice"}',
    });
    expect(again.status).toBe(409);
    expect((await api<TicketDetail>('GET', `/api/tickets/${id}`)).events).toHaveLength(detail.events.length);
  });

  test('creates and edits private apps', async () => {
    const created = await api<App>('POST', '/api/apps', { key: 'diary', name: 'Diary', prefix: 'DIA', private: true });
    expect(created.private).toBe(true);
    expect((await api<App>('PATCH', '/api/apps/diary', { private: false })).private).toBe(false);
    const apps = await api<AppWithCounts[]>('GET', '/api/apps');
    expect(apps.map((app) => [app.key, app.private])).toEqual([
      ['diary', false],
      ['storm', false],
    ]);
    const bad = await fetch(`${base}/api/apps/diary`, { method: 'PATCH', body: JSON.stringify({ private: 'yes' }) });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: '"private" must be true or false' });
  });

  test('approving merges the pull requests at once, refresh reads GitHub again', async () => {
    const url = 'https://github.com/acme/storm/pull/31';
    prHost.set(url, { checks: 'pending', title: 'Fix the chart' });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'With a PR' });
    handOver(id, url, 's1');

    const refreshed = await api<TicketDetail>('POST', `/api/tickets/${id}/prs/refresh`);
    expect(refreshed.prs).toMatchObject([{ number: 31, title: 'Fix the chart', state: 'open', checks: 'pending' }]);

    await api('PATCH', `/api/tickets/${id}`, { status: 'done' });
    await Bun.sleep(50);
    expect(prHost.merges).toEqual([]);
    prHost.set(url, { checks: 'failing' });
    await api('POST', `/api/tickets/${id}/prs/refresh`);
    // The session that worked on it is resumed to repair it: nothing left for the owner to unblock.
    const repairing = await waitForTicket(id, (ticket) => ticket.events.at(-1)?.title === 'Fixing PR #31: CI failed');
    expect(repairing.prs).toMatchObject([{ mergeBlocker: 'CI failed' }]);
    expect(await api<TicketSummary[]>('GET', '/api/tickets?merge=blocked')).toEqual([]);
    expect((await api<AppWithCounts[]>('GET', '/api/apps')).find((app) => app.key === 'storm')?.unmerged).toBe(0);

    prHost.set(url, { checks: 'passing' });
    const merged = await api<TicketDetail>('POST', `/api/tickets/${id}/prs/refresh`);
    expect(merged.prs).toMatchObject([{ state: 'merged', mergeBlocker: null }]);
    expect(prHost.merges).toEqual([url]);
    expect(await api<TicketSummary[]>('GET', '/api/tickets?merge=blocked')).toEqual([]);

    const next = 'https://github.com/acme/storm/pull/32';
    prHost.set(next, {});
    const second = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Merged on approval' });
    handOver(second.id, next, 's1');
    await api('PATCH', `/api/tickets/${second.id}`, { status: 'done' });
    const done = await waitForTicket(second.id, (ticket) => ticket.prs[0]?.state === 'merged');
    expect(done.events.at(-1)).toMatchObject({ author: 'stripbay', title: 'PR #32 merged as 9d1e5b7', body: next });

    const followed = 'https://github.com/acme/storm/pull/35';
    prHost.set(followed, {});
    const third = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Merged to follow up' });
    handOver(third.id, followed, 's1');
    await api('PATCH', `/api/tickets/${third.id}`, { status: 'doing', approve: true });
    const following = await waitForTicket(third.id, (ticket) => ticket.prs[0]?.state === 'merged');
    expect(following.status).toBe('doing');
  }, 30_000);

  test('serves the journal, the latest first, with the loops running in the background', async () => {
    recordJournal(store, { source: 'update', kind: 'problem', title: 'Update blocked: on a branch' });
    const page = await api<JournalPage>('GET', '/api/journal');
    expect(page.entries[0]).toMatchObject({ source: 'update', kind: 'problem', title: 'Update blocked: on a branch' });
    expect(page.entries.map((entry) => entry.title)).toContain(`Server started on port ${server.port}`);
    expect(page.loops.map((loop) => loop.name)).toEqual([
      'Pull requests',
      'Local merges',
      'Setup of the apps',
      'Database backup',
      'Agents stopped on an error',
      'Session cleanup',
      'Tidying up',
    ]);
    expect(page.loops[0]).toMatchObject({ everyMs: 60_000, state: expect.stringMatching(/^\d+ watched$/) });
    expect(page.loops[1]?.lastRunAt).not.toBeNull(); // the backup runs at start
  });

  test('a merge moves the local checkout of the app to origin/main', async () => {
    const { checkout, author } = repos();
    updateApp(store, 'storm', { paths: [checkout] });
    const merged = push(author, { 'src/chart.ts': 'the merged work' });
    const url = 'https://github.com/acme/storm/pull/40';
    prHost.set(url, {});
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Pulled once merged' });
    handOver(id, url, 's1');
    await api('PATCH', `/api/tickets/${id}`, { status: 'done' });
    const pulled = () => listJournal(store, { source: 'checkouts', limit: 1 })[0]?.title;
    for (let attempt = 0; attempt < 100 && !pulled(); attempt++) await Bun.sleep(20);
    expect(await headOf(checkout)).toBe(merged);
    expect(pulled()).toMatch(new RegExp(`^Pulled /.*/checkout to ${merged.slice(0, 7)}$`));
  }, 30_000);

  test('approving a ticket merges its branch into main at once, where there is no GitHub', async () => {
    const { checkout } = repos();
    updateApp(store, 'storm', { paths: [checkout] });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Merged here' });
    const branch = `${id.toLowerCase()}-merged-here`;
    git(checkout, 'checkout', '--quiet', '-b', branch);
    commit(checkout, { 'src/chart.ts': 'the merged work' });
    git(checkout, 'checkout', '--quiet', 'main');
    const delivery = { root: checkout, branch, base: 'main', subject: `Merged here (${id})`, body: '' };
    writeTx(cli, () => recordLocalDelivery(cli, id, delivery, nowIso()));
    addEntry(cli, id, { kind: 'summary', title: 'Shipped' }, agent('s1'));
    await api('PATCH', `/api/tickets/${id}`, { status: 'done' });
    const merged = await waitForTicket(id, (ticket) => ticket.localMerge?.mergedAt != null);
    const main = await headOf(checkout);
    expect(merged.events.at(-1)).toMatchObject({
      author: 'stripbay',
      title: `Branch ${branch} merged into main as ${main.slice(0, 7)}`,
    });
    expect(git(checkout, 'log', '-1', '--format=%s')).toBe(`Merged here (${id})`);
  }, 30_000);

  test('dropping a ticket closes its pull request at once', async () => {
    const url = 'https://github.com/acme/storm/pull/33';
    prHost.set(url, {});
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Bad idea' });
    handOver(id, url, 's1');
    await api('PATCH', `/api/tickets/${id}`, { status: 'dropped' });
    const closed = await waitForTicket(id, (ticket) => ticket.prs[0]?.state === 'closed');
    expect(closed.status).toBe('dropped');
    expect(closed.events.at(-1)).toMatchObject({ author: 'stripbay', title: 'PR #33 closed', body: url });
    expect(prHost.closes).toEqual([url]);
  }, 30_000);

  test('closing a ticket with its pull request left open neither merges nor closes it', async () => {
    const url = 'https://github.com/acme/storm/pull/36';
    prHost.set(url, {});
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Waits on a colleague' });
    handOver(id, url, 's1');
    const closed = await api<TicketDetail>('PATCH', `/api/tickets/${id}`, { status: 'done', leavePrsOpen: true });
    expect(closed).toMatchObject({ status: 'done', prs: [{ links: [{ ticketId: id, approved: false }] }] });
    expect(closed.events.at(-1)?.title).toBe('Status: review → done, PR left open');
    await Bun.sleep(50);
    expect([...prHost.merges, ...prHost.closes]).not.toContain(url);
  });

  test('an app can be set to manual merge', async () => {
    const created = await api<App>('POST', '/api/apps', { key: 'hand', name: 'Hand', prefix: 'HAND' });
    expect(created.manualMerge).toBe(false);
    expect((await api<App>('PATCH', '/api/apps/hand', { manualMerge: true })).manualMerge).toBe(true);
    await api('DELETE', '/api/apps/hand');
  });

  test('keeps the agent presets set in Settings, refusing a model it does not offer', async () => {
    const path = '/api/settings/agent-presets';
    const haiku = { model: 'haiku', effort: 'low' };
    const fable = { model: 'fable', effort: 'max' };
    expect(await api('PUT', path, [fable, haiku])).toEqual([haiku, fable]);
    expect(await api('GET', path)).toEqual([haiku, fable]);
    const bad = await fetch(`${base}${path}`, {
      method: 'PUT',
      body: JSON.stringify([{ model: 'gpt', effort: 'low' }]),
    });
    expect(bad.status).toBe(400);
    expect(await api('GET', path)).toEqual([haiku, fable]);
  });

  test('launches an agent on a ticket, with the model and the effort asked for', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'For an agent' });
    const agentPath = `/api/tickets/${id}/agent`;
    const bad = await fetch(`${base}${agentPath}`, {
      method: 'POST',
      body: JSON.stringify({ model: 'gpt', effort: 'low' }),
    });
    expect(bad.status).toBe(400);
    const launched = await api<TicketDetail>('POST', agentPath, { model: 'haiku', effort: 'low' });
    expect(launched).toMatchObject({ status: 'doing', branch: `${id.toLowerCase()}-for-an-agent` });
    expect(launched.sessions).toHaveLength(1);
    expect(launched.events.map((event) => event.title)).toContain('Agent launched: Haiku, low effort');
    expect(launcher.requests.at(-1)).toMatchObject({ model: 'haiku', effort: 'low' });
    launcher.error = 'Workspace not trusted';
    const failed = await fetch(`${base}${agentPath}`, {
      method: 'POST',
      body: JSON.stringify({ model: 'opus', effort: 'max' }),
    });
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ error: `Agent not launched on ${id}`, journal: expect.any(Number) });
    launcher.error = null;
    expect(journalOf(id)).toEqual([
      { kind: 'problem', title: `Agent not launched on ${id}`, detail: 'Workspace not trusted' },
      { kind: 'action', title: `Agent launched on ${id}`, detail: 'Haiku, low effort' },
    ]);
    const [gone] = updateApp(store, 'storm', { paths: [tempDir()] }).paths;
    rmSync(gone ?? '', { recursive: true });
    const refused = await fetch(`${base}${agentPath}`, {
      method: 'POST',
      body: JSON.stringify({ model: 'opus', effort: 'max' }),
    });
    expect(refused.status).toBe(400);
    expect(journalOf(id)).toHaveLength(2); // Stripbay's own refusal is the owner's to read, no news for the journal
  });

  test('launches the agent chosen with a new ticket once it is rewritten, or says why it could not', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    const agent = { model: 'sonnet', effort: 'medium' };
    const typed = 'the chart flickers, an agent should fix it';
    const created = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: typed, agent });
    expect(created).toMatchObject({ title: typed, pendingAgent: agent });
    const launched = await waitForTicket(created.id, (ticket) => ticket.status === 'doing');
    expect(launched).toMatchObject({ title: 'Short title', pendingAgent: null });
    expect(launched.events.map((event) => event.title)).toContain('Agent launched: Sonnet, medium effort');
    expect(launcher.requests.at(-1)).toMatchObject({ ...agent, prompt: expect.stringContaining('Short title') });

    launcher.error = 'Workspace not trusted';
    const failing = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'fix it too', agent });
    const failed = await waitForTicket(failing.id, (ticket) => ticket.pendingAgent === null);
    launcher.error = null;
    expect(failed.status).toBe('todo');
    expect(failed.events.at(-1)).toMatchObject({ author: 'stripbay', body: 'Workspace not trusted' });

    const bad = await fetch(`${base}/api/tickets`, {
      method: 'POST',
      body: JSON.stringify({ app: 'storm', title: 'Bad agent', agent: { model: 'gpt', effort: 'low' } }),
    });
    expect(bad.status).toBe(400);
  });

  test('launches the agent of a scheduled ticket at its time, by Stripbay', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    const agent = { model: 'haiku', effort: 'low' };
    const { id } = await api<TicketDetail>('POST', '/api/tickets', {
      app: 'storm',
      title: 'Check at noon',
      type: 'bug',
    });
    await waitForRewrite(id);
    const startAt = new Date(Date.now() + 300).toISOString();
    const scheduled = await api<TicketDetail>('PUT', `/api/tickets/${id}/schedule`, { startAt, agent });
    expect(scheduled).toMatchObject({ status: 'todo', startAt, pendingAgent: agent });
    const launched = await waitForTicket(id, (ticket) => ticket.status === 'doing');
    expect(launched).toMatchObject({ startAt: null, pendingAgent: null });
    expect(launched.events.find((event) => event.title.startsWith('Agent launched'))).toMatchObject({
      author: 'stripbay',
      title: 'Agent launched by its schedule: Haiku, low effort',
      body: '',
    });
    expect(journalOf(id).at(-1)).toMatchObject({
      title: `Agent launched on ${id}`,
      detail: expect.stringContaining('by its schedule'),
    });

    const other = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Later', type: 'bug' });
    const later = new Date(Date.now() + 3_600_000).toISOString();
    await api<TicketDetail>('PUT', `/api/tickets/${other.id}/schedule`, { startAt: later, agent });
    const removed = await api<TicketDetail>('DELETE', `/api/tickets/${other.id}/schedule`);
    expect(removed).toMatchObject({ startAt: null, pendingAgent: null });
    expect(removed.events.at(-1)?.title).toBe('Schedule removed');
  });

  test('keeps the agent the CLI starts when it names none, Opus at xhigh effort until one is set', async () => {
    expect(await api('GET', '/api/settings/cli-agent')).toEqual({ model: 'opus', effort: 'xhigh' });
    const sonnet = { model: 'sonnet', effort: 'high' };
    expect(await api('PUT', '/api/settings/cli-agent', sonnet)).toEqual(sonnet);
    expect(await api('GET', '/api/settings/cli-agent')).toEqual(sonnet);
    await api('PUT', '/api/settings/cli-agent', { model: 'opus', effort: 'xhigh' });
  });

  test('launches from the CLI the agent set in Settings for what it leaves out, signed by the session that asks', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    await api('PUT', '/api/settings/cli-agent', { model: 'sonnet', effort: 'high' });
    const launch = (args: string[], sessionId?: string) =>
      runCli(store.home, ['launch', ...args], { sessionId, env: { STRIPBAY_PORT: String(server.port) } });
    const owned = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Launched by the owner' });
    const asked = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Launched by a session' });

    const byOwner = await launch([owned.id]);
    expect(byOwner.stdout).toStartWith(`Agent launched on ${owned.id}: Sonnet at high effort http://`);
    expect(launcher.requests.at(-1)).toMatchObject({ model: 'sonnet', effort: 'high' });
    await api('PATCH', `/api/tickets/${owned.id}`, { status: 'review' });
    expect((await launch([owned.id])).stderr).toBe(
      `stripbay: No agent launched on ${owned.id}: ${owned.id} is in review: an agent starts on a ticket still to do\n`,
    );

    expect((await launch([asked.id, '--effort', 'max'], 'peer')).stdout).toContain('Sonnet at max effort');
    expect(launcher.requests.at(-1)).toMatchObject({ model: 'sonnet', effort: 'max' });
    const launched = await api<TicketDetail>('GET', `/api/tickets/${asked.id}`);
    expect(launched.events.find((event) => event.title.startsWith('Agent launched'))).toMatchObject({
      author: 'agent',
      sessionId: 'peer',
      title: 'Agent launched: Sonnet, max effort',
    });
    expect(launched.sessions.map((session) => session.sessionId)).not.toContain('peer');
    await api('PUT', '/api/settings/cli-agent', { model: 'opus', effort: 'xhigh' });
  });

  test('keeps the tint of the sidebar, a preset or a custom one, and refuses what is neither', async () => {
    expect(await api('GET', '/api/settings/tint')).toEqual({ preset: 'petrol', custom: null });
    const coral = { hue: 20, lightness: 0.62, chroma: 0.16 };
    expect(await api('PUT', '/api/settings/tint', { preset: null, custom: coral })).toEqual({
      preset: null,
      custom: coral,
    });
    expect(await api('PUT', '/api/settings/tint', { preset: 'sage', custom: coral })).toEqual({
      preset: 'sage',
      custom: coral,
    });
    await expect(api('PUT', '/api/settings/tint', { preset: 'mauve', custom: null })).rejects.toThrow('not a preset');
    await expect(api('PUT', '/api/settings/tint', { preset: null, custom: null })).rejects.toThrow('custom');
    const black = { ...coral, lightness: 0 };
    await expect(api('PUT', '/api/settings/tint', { preset: null, custom: black })).rejects.toThrow('out of range');
    expect(await api('GET', '/api/settings/tint')).toEqual({ preset: 'sage', custom: coral });
    await api('PUT', '/api/settings/tint', { preset: 'petrol', custom: null });
  });

  test('serves the conversation of a session that worked on the ticket', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Talkative' });
    const launch = { model: 'haiku', effort: 'low' };
    const sessionId = (await api<TicketDetail>('POST', `/api/tickets/${id}/agent`, launch)).sessions[0]?.sessionId;
    const previous = process.env.CLAUDE_CONFIG_DIR;
    process.env.CLAUDE_CONFIG_DIR = tempDir();
    mkdirSync(join(process.env.CLAUDE_CONFIG_DIR, 'projects', '-repo'), { recursive: true });
    const reply = { type: 'assistant', message: { content: [{ type: 'text', text: 'On it' }] } };
    writeFileSync(
      join(process.env.CLAUDE_CONFIG_DIR, 'projects', '-repo', `${sessionId}.jsonl`),
      JSON.stringify(reply),
    );
    try {
      const conversation = await api('GET', `/api/tickets/${id}/sessions/${sessionId}/conversation`);
      expect(conversation).toMatchObject([{ kind: 'reply', text: 'On it' }]);
      expect((await fetch(`${base}/api/tickets/${id}/sessions/other/conversation`)).status).toBe(404);
    } finally {
      if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = previous;
    }
  });

  test('stops the background agent of a ticket, which goes back to todo', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Launched by mistake' });
    const launch = { model: 'haiku', effort: 'low' };
    const sessionId = (await api<TicketDetail>('POST', `/api/tickets/${id}/agent`, launch)).sessions[0]?.sessionId;
    const stopPath = `/api/tickets/${id}/sessions/${sessionId}/stop`;
    expect((await fetch(`${base}${stopPath}`, { method: 'POST' })).status).toBe(409);
    const previous = process.env.CLAUDE_CONFIG_DIR;
    process.env.CLAUDE_CONFIG_DIR = runningSession({ pid: process.pid, sessionId, jobId: 'job-http' });
    try {
      const stopped = await api<TicketDetail>('POST', stopPath);
      expect(stopped.status).toBe('todo');
      expect(launcher.stopped.at(-1)).toBe('job-http');
      expect(journalOf(id)[0]?.title).toBe(`Agent stopped on ${id}`);
    } finally {
      if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = previous;
    }
  });

  test('deletes a ticket with its background agent, removed first, or keeps both when it resists', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Not wanted after all' });
    const launch = { model: 'haiku', effort: 'low' };
    const sessionId = (await api<TicketDetail>('POST', `/api/tickets/${id}/agent`, launch)).sessions[0]?.sessionId;
    const previous = process.env.CLAUDE_CONFIG_DIR;
    process.env.CLAUDE_CONFIG_DIR = runningSession({ pid: process.pid, sessionId, jobId: 'job-unwanted' });
    try {
      launcher.error = 'Claude Code is not answering';
      expect((await fetch(`${base}/api/tickets/${id}?agents=remove`, { method: 'DELETE' })).status).toBe(502);
      expect(journalOf(id)[0]?.title).toBe(`Agents of ${id} not stopped, ticket kept`);
      expect((await fetch(`${base}/api/tickets/${id}`)).status).toBe(200);
      launcher.error = null;
      expect(await api('DELETE', `/api/tickets/${id}?agents=remove`)).toEqual({ ok: true });
      expect(launcher.removed.at(-1)).toBe(sessionId);
      expect((await fetch(`${base}/api/tickets/${id}`)).status).toBe(404);
    } finally {
      launcher.error = null;
      if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = previous;
    }
  });

  test('deletes the agent of a ticket once it stopped', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'In the wrong app' });
    const launch = { model: 'haiku', effort: 'low' };
    const sessionId = (await api<TicketDetail>('POST', `/api/tickets/${id}/agent`, launch)).sessions[0]?.sessionId;
    const deleted = await api<TicketDetail>('DELETE', `/api/tickets/${id}/sessions/${sessionId}`);
    expect(deleted).toMatchObject({ status: 'todo', sessions: [] });
    expect(deleted.events.at(-1)?.title).toBe(`Agent deleted: ${sessionId}`);
    expect((await fetch(`${base}/api/tickets/${id}/sessions/${sessionId}`, { method: 'DELETE' })).status).toBe(404);
  });

  test('resets a ticket: its background agent stops, its worktree goes, or nothing moves when one resists', async () => {
    const { checkout } = repos();
    updateApp(store, 'storm', { paths: [checkout] });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Wrong description' });
    const launch = { model: 'haiku', effort: 'low' };
    const sessionId = (await api<TicketDetail>('POST', `/api/tickets/${id}/agent`, launch)).sessions[0]?.sessionId;
    const branch = `${id.toLowerCase()}-wrong-description`;
    git(checkout, 'worktree', 'add', '--quiet', '-b', branch, join(checkout, '.claude', 'worktrees', branch));
    const worktree = realpathSync(join(checkout, '.claude', 'worktrees', branch));
    const previous = process.env.CLAUDE_CONFIG_DIR;
    const runningUntilStopped = launcher.stop;
    process.env.CLAUDE_CONFIG_DIR = runningSession({ pid: process.pid, sessionId, jobId: 'job-wrong' });
    launcher.stop = async (jobId, pid) => {
      await runningUntilStopped(jobId, pid);
      process.env.CLAUDE_CONFIG_DIR = runningSession({});
    };
    try {
      launcher.error = 'Claude Code is not answering';
      expect((await fetch(`${base}/api/tickets/${id}/reset`, { method: 'POST' })).status).toBe(502);
      expect(journalOf(id)[0]?.title).toBe(`${id} not reset`);
      expect((await api<TicketDetail>('GET', `/api/tickets/${id}`)).sessions).toHaveLength(1);
      launcher.error = null;

      const reset = await api<TicketDetail>('POST', `/api/tickets/${id}/reset`);
      expect(launcher.stopped.at(-1)).toBe('job-wrong');
      expect(launcher.removed.at(-1)).toBe(sessionId);
      expect(reset).toMatchObject({ status: 'todo', sessions: [], branch: null });
      expect(reset.events.map(({ title, body }) => [title, body])).toEqual([
        ['Created', ''],
        ['Ticket reset', `Removed the worktree ${worktree}, the branch ${branch}.`],
      ]);
      expect(git(checkout, 'worktree', 'list')).not.toContain(worktree);
      expect(journalOf(id)[0]?.title).toBe(`${id} reset`);
    } finally {
      launcher.error = null;
      launcher.stop = runningUntilStopped;
      if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = previous;
    }
  });

  test('resumes the session of a ticket that ended, once', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Left alone' });
    const launch = { model: 'haiku', effort: 'low' };
    const sessionId = (await api<TicketDetail>('POST', `/api/tickets/${id}/agent`, launch)).sessions[0]?.sessionId;
    const resumed = await api<TicketDetail>('POST', `/api/tickets/${id}/sessions/${sessionId}/resume`);
    expect(resumed.events.at(-1)?.title).toBe(`Agent resumed: ${sessionId}`);
    expect(launcher.resumed.at(-1)).toMatchObject({
      sessionId,
      prompt: expect.stringContaining(`stripbay claim ${id}`),
    });
    expect((await fetch(`${base}/api/tickets/${id}/sessions/other/resume`, { method: 'POST' })).status).toBe(404);
    expect(journalOf(id)[0]?.title).toBe(`Agent resumed on ${id}`);
  });

  test('says on the ticket that an answer of the owner woke no agent, and why', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Asks something' });
    const launch = { model: 'haiku', effort: 'low' };
    const sessionId = (await api<TicketDetail>('POST', `/api/tickets/${id}/agent`, launch)).sessions[0]?.sessionId;
    const resume = `/api/tickets/${id}/sessions/${sessionId}/resume`;
    const unheard = async () =>
      (await api<TicketDetail>('GET', `/api/tickets/${id}`)).events.filter((event) => event.author === 'stripbay');
    launcher.error = 'Claude Code does not answer';
    try {
      expect((await fetch(`${base}${resume}`, { method: 'POST' })).ok).toBe(false);
      expect(await unheard()).toEqual([]); // nothing of his waits

      await api('POST', `/api/tickets/${id}/events`, { kind: 'comment', title: 'Go ahead' });
      expect((await fetch(`${base}${resume}`, { method: 'POST' })).ok).toBe(false);
      expect(await unheard()).toMatchObject([
        { title: 'Agent not resumed: your answer did not reach it', body: 'Claude Code does not answer' },
      ]);
    } finally {
      launcher.error = null;
    }
    await api('POST', resume);
    expect(launcher.resumed.at(-1)).toMatchObject({ sessionId, prompt: expect.stringContaining('comment: Go ahead') });
  });

  test('wakes the agent of a ticket with the comment a session wrote there, never for that agent itself', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Handed over' });
    const launch = { model: 'haiku', effort: 'low' };
    const sessionId = (await api<TicketDetail>('POST', `/api/tickets/${id}/agent`, launch)).sessions[0]?.sessionId;
    await api('PATCH', `/api/tickets/${id}`, { status: 'review' });
    const by = agent('peer');
    const comment = addEntry(cli, id, { kind: 'comment', title: 'Rebase on main' }, by);

    const woken = await api<TicketDetail>('POST', `/api/tickets/${id}/wake`, { comment: comment.id, by });
    expect(woken.status).toBe('doing');
    expect(woken.events.at(-1)).toMatchObject({
      author: 'agent',
      sessionId: 'peer',
      title: `Agent resumed: ${sessionId}, woken by another session`,
    });
    expect(launcher.resumed.at(-1)).toMatchObject({
      sessionId,
      prompt: expect.stringContaining(`\n\n${id} comment: Rebase on main`),
    });
    expect(journalOf(id)[0]?.title).toBe(`Agent woken by a session on ${id}`);

    const self = agent(sessionId ?? '');
    const own = addEntry(cli, id, { kind: 'comment', title: 'Me again' }, self);
    const refused = await fetch(`${base}/api/tickets/${id}/wake`, {
      method: 'POST',
      body: JSON.stringify({ comment: own.id, by: self }),
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: `You are the agent of ${id}: a session cannot wake itself` });
  });

  test('brings the owner words to a session sitting in the background, and leaves one in a terminal to its claim', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Waits for a go-ahead' });
    const launch = { model: 'haiku', effort: 'low' };
    const sessionId = (await api<TicketDetail>('POST', `/api/tickets/${id}/agent`, launch)).sessions[0]?.sessionId;
    await api('POST', `/api/tickets/${id}/events`, { kind: 'comment', title: 'Go ahead, deploy' });
    const wordsPath = `/api/tickets/${id}/sessions/${sessionId}/words`;
    const previous = process.env.CLAUDE_CONFIG_DIR;
    try {
      const file = { pid: process.pid, sessionId, status: 'shell' };
      process.env.CLAUDE_CONFIG_DIR = runningSession(file);
      const refused = await fetch(`${base}${wordsPath}`, { method: 'POST' });
      expect(refused.status).toBe(409);
      expect(await refused.json()).toEqual({
        error: `The session "${sessionId}" runs in a terminal, not in the background`,
      });

      process.env.CLAUDE_CONFIG_DIR = runningSession({ ...file, jobId: 'job-words' });
      expect(await api('POST', wordsPath)).toEqual({ ok: true });
      expect(launcher.stopped.at(-1)).toBe('job-words');
      expect(launcher.resumed.at(-1)).toMatchObject({
        sessionId,
        prompt: expect.stringContaining(`${id} comment: Go ahead, deploy\n`),
      });
      expect(journalOf(id)[0]?.title).toBe(`Owner's words brought to the agent on ${id}`);
      expect((await fetch(`${base}${wordsPath}`, { method: 'POST' })).status).toBe(409); // told already
    } finally {
      if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = previous;
    }
  });

  test('resumes the agent of an approved ticket whose pull request has a conflict', async () => {
    updateApp(store, 'storm', { paths: [tempDir()] });
    const url = 'https://github.com/acme/storm/pull/34';
    prHost.set(url, { mergeable: 'conflicting' });
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Conflicting' });
    const launch = { model: 'haiku', effort: 'low' };
    const sessionId = (await api<TicketDetail>('POST', `/api/tickets/${id}/agent`, launch)).sessions[0]?.sessionId;
    handOver(id, url, sessionId);
    await api('PATCH', `/api/tickets/${id}`, { status: 'done' });
    const resumed = await waitForTicket(id, (ticket) => ticket.events.at(-1)?.title === 'Fixing PR #34: conflict');
    expect(resumed.events.slice(-3).map(({ author, title }) => [author, title])).toEqual([
      ['stripbay', 'PR #34 not merged: conflict'],
      ['stripbay', `Agent resumed: ${sessionId}`],
      ['agent', 'Fixing PR #34: conflict'],
    ]);
    expect(launcher.resumed.at(-1)).toMatchObject({
      sessionId,
      prompt: expect.stringContaining(`stripbay claim ${id}`),
    });
    const count = launcher.resumed.length;
    await api('POST', `/api/tickets/${id}/prs/refresh`);
    expect(launcher.resumed).toHaveLength(count);
    expect(journalOf(id).map((entry) => entry.title)).toContain(`Agent resumed on ${id} to unblock its merge`);
  });

  test('validates input', async () => {
    const bad = await fetch(`${base}/api/tickets`, {
      method: 'POST',
      body: JSON.stringify({ app: 'storm', title: 'x', type: 'epic' }),
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'Invalid type "epic", expected one of: bug, feature, idea, chore' });
    const conflict = await fetch(`${base}/api/apps`, {
      method: 'POST',
      body: JSON.stringify({ key: 'storm', name: 'x', prefix: 'X' }),
    });
    expect(conflict.status).toBe(409);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });

  test('rejects foreign hosts and cross-site writes', async () => {
    expect((await rawGet('/api/apps', 'evil.example:80')).status).toBe(403);
    const crossSite = await fetch(`${base}/api/tickets`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
      body: JSON.stringify({ app: 'storm', title: 'x' }),
    });
    expect(crossSite.status).toBe(403);
    const sameSite = await fetch(`${base}/api/tickets`, {
      method: 'POST',
      headers: { Origin: base },
      body: JSON.stringify({ app: 'storm', title: 'Same origin' }),
    });
    expect(sameSite.status).toBe(201);
  });

  test('stores uploaded files and serves them with ranges and a sandbox for HTML', async () => {
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Uploads' });
    const form = new FormData();
    form.set('kind', 'comment');
    form.set('title', 'Look at this');
    form.append('files', new File(['0123456789'], 'clip.mp4', { type: 'video/mp4' }));
    form.append('files', new File(['<script>1</script>'], 'report.html'));
    form.set('captions', JSON.stringify(['the clip']));
    const response = await fetch(`${base}/api/tickets/${id}/events`, { method: 'POST', body: form });
    expect(response.status).toBe(201);
    const event: TicketEvent = JSON.parse(await response.text());
    expect(event).toMatchObject({ kind: 'comment', author: 'user', title: 'Look at this' });
    const [clip, report] = event.artifacts;
    expect(clip).toMatchObject({ kind: 'video', caption: 'the clip', size: 10 });

    const ranged = await fetch(`${base}${clip?.url}`, { headers: { Range: 'bytes=2-5' } });
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(await ranged.text()).toBe('2345');

    const html = await fetch(`${base}${report?.url}`);
    expect(html.headers.get('content-security-policy')).toBe('sandbox allow-scripts allow-popups');
    expect(html.headers.get('content-type')).toStartWith('text/html');

    for (const path of [
      `/artifacts/${id}/..%2F..%2Fstripbay.db`,
      '/artifacts/..%2F/stripbay.db',
      `/artifacts/${id}/.x`,
    ]) {
      expect((await fetch(`${base}${path}`)).status).toBe(404);
    }
  });

  test('serves any text file as plain text a tab shows, a PDF unsandboxed, an archive as it is', async () => {
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Files' });
    const form = new FormData();
    form.set('kind', 'comment');
    form.set('title', 'Files');
    form.append('files', new File(['print("été")'], 'run.py'));
    form.append('files', new File(['%PDF-1.7'], 'plan.pdf'));
    form.append('files', new File([new Uint8Array([0x1f, 0x8b, 8, 0])], 'sources.tgz'));
    const response = await fetch(`${base}/api/tickets/${id}/events`, { method: 'POST', body: form });
    const event: TicketEvent = JSON.parse(await response.text());
    const [script, pdf, archive] = await Promise.all(
      event.artifacts.map((artifact) => fetch(`${base}${artifact.url}`)),
    );
    expect(script?.headers.get('content-type')).toBe('text/plain;charset=utf-8');
    expect(script?.headers.get('content-security-policy')).toBe('sandbox allow-scripts allow-popups');
    expect(await script?.text()).toBe('print("été")');
    expect(pdf?.headers.get('content-type')).toBe('application/pdf');
    expect(pdf?.headers.get('content-security-policy')).toBeNull();
    expect(archive?.headers.get('content-type')).toBe('application/octet-stream');
  });

  test('pins an artifact to its app, serves the copy sandboxed, and unpins it', async () => {
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Pins' });
    const form = new FormData();
    form.set('kind', 'comment');
    form.set('title', 'Report');
    form.append('files', new File(['<script>1</script>'], 'pinned.html'));
    const response = await fetch(`${base}/api/tickets/${id}/events`, { method: 'POST', body: form });
    const [report] = (JSON.parse(await response.text()) as TicketEvent).artifacts;

    const pin = await api<Pin>('POST', `/api/artifacts/${report?.id}/pin`);
    expect(pin).toMatchObject({ app: 'storm', ticketId: id, artifactId: report?.id, url: '/pins/storm/pinned.html' });
    expect((await api<Pin[]>('GET', '/api/apps/STORM/pins')).map((pinned) => pinned.id)).toContain(pin.id);
    const ticket = await api<TicketDetail>('GET', `/api/tickets/${id}`);
    expect(ticket.events.flatMap((event) => event.artifacts).map((artifact) => artifact.pinId)).toEqual([pin.id]);

    const copy = await fetch(`${base}${pin.url}`);
    expect(copy.headers.get('content-security-policy')).toBe('sandbox allow-scripts allow-popups');
    expect(await copy.text()).toBe('<script>1</script>');
    for (const path of ['/pins/storm/..%2F..%2Fstripbay.db', '/pins/..%2F/stripbay.db', '/pins/storm/.x']) {
      expect((await fetch(`${base}${path}`)).status).toBe(404);
    }

    expect(await api<Pin>('PATCH', `/api/pins/${pin.id}`, { title: 'Datasheet' })).toMatchObject({
      title: 'Datasheet',
    });
    expect(await api<Pin>('PATCH', `/api/pins/${pin.id}`, { title: null })).toMatchObject({ title: null });
    expect((await fetch(`${base}/api/pins/${pin.id}`, { method: 'PATCH', body: '{}' })).status).toBe(400);

    expect(await api('DELETE', `/api/pins/${pin.id}`)).toEqual({ ok: true });
    expect((await fetch(`${base}${pin.url}`)).status).toBe(404);
    expect((await fetch(`${base}/api/pins/${pin.id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await fetch(`${base}/api/artifacts/x/pin`, { method: 'POST' })).status).toBe(400);
    expect((await fetch(`${base}/api/apps/nope/pins`)).status).toBe(404);
  });

  test('serves a folder attached whole, the files its page loads with their own type, and pins it whole', async () => {
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Folder' });
    const site = join(tempDir(), 'site');
    mkdirSync(join(site, 'shots'), { recursive: true });
    writeFileSync(join(site, 'index.html'), '<img src="shots/a b.png">');
    writeFileSync(join(site, 'shots', 'a b.png'), 'png');
    writeFileSync(join(site, 'data.js'), 'window.D = 1;');
    const attachment = { type: 'file' as const, path: site, caption: '' };
    const entry = addEntry(store, id, { kind: 'comment', title: 'Pages', attachments: [attachment] }, USER);
    const [report] = entry.artifacts;
    const page = await fetch(`${base}${report?.url}`);
    expect(page.headers.get('content-security-policy')).toBe('sandbox allow-scripts allow-popups');
    expect(await page.text()).toBe('<img src="shots/a b.png">');
    const image = await fetch(new URL('shots/a%20b.png', `${base}${report?.url}`));
    expect(image.headers.get('content-type')).toBe('image/png');
    expect(await image.text()).toBe('png');
    const script = await fetch(new URL('data.js', `${base}${report?.url}`));
    expect(script.headers.get('content-type')).toStartWith('text/javascript');
    const folder = `/artifacts/${id}/${entry.id}-site`;
    for (const path of [`${folder}/..%2F..%2F..%2Fstripbay.db`, `${folder}/shots/`, `${folder}/shots//a%20b.png`]) {
      expect((await fetch(`${base}${path}`)).status).toBe(404);
    }

    const pin = await api<Pin>('POST', `/api/artifacts/${report?.id}/pin`);
    expect(pin.url).toBe('/pins/storm/site/index.html');
    expect(await (await fetch(new URL('shots/a%20b.png', `${base}${pin.url}`))).text()).toBe('png');
    expect(await api('DELETE', `/api/pins/${pin.id}`)).toEqual({ ok: true });
    expect(existsSync(join(store.home, 'pins', 'storm', 'site'))).toBe(false);
  });

  test('shows the file of an artifact, or the copy of its pin, in the Finder', async () => {
    const { id } = await api<TicketDetail>('POST', '/api/tickets', { app: 'storm', title: 'Reveal' });
    const form = new FormData();
    form.set('kind', 'comment');
    form.set('title', 'Report');
    form.append('files', new File(['<h1>1</h1>'], 'shared.html'));
    const response = await fetch(`${base}/api/tickets/${id}/events`, { method: 'POST', body: form });
    const [report] = (JSON.parse(await response.text()) as TicketEvent).artifacts;

    expect(await api('POST', `/api/artifacts/${report?.id}/reveal`)).toEqual({ ok: true });
    const pin = await api<Pin>('POST', `/api/artifacts/${report?.id}/pin`);
    expect(await api('POST', `/api/pins/${pin.id}/reveal`)).toEqual({ ok: true });
    expect(revealed).toEqual([report?.url, pin.url].map((url) => join(store.home, decodeURIComponent(url ?? ''))));
    expect((await fetch(`${base}/api/artifacts/x/reveal`, { method: 'POST' })).status).toBe(400);
    expect((await fetch(`${base}/api/artifacts/99999/reveal`, { method: 'POST' })).status).toBe(404);
    expect((await fetch(`${base}/api/pins/99999/reveal`, { method: 'POST' })).status).toBe(404);
  });

  test('serves the web UI with SPA fallback and no traversal', async () => {
    expect(await (await fetch(`${base}/assets/app.js`)).text()).toBe('console.log(1)');
    expect(await (await fetch(`${base}/t/STORM-1`)).text()).toBe('<div id="app"></div>');
    expect(await (await fetch(`${base}/..%2F..%2Fpackage.json`)).text()).toBe('<div id="app"></div>');
    expect((await fetch(`${base}/api/nope`)).status).toBe(404);
  });

  test('answers malformed requests with a JSON error, never a debug page', async () => {
    const nul = await fetch(`${base}/%00`);
    expect(nul.status).toBe(404);
    expect(await nul.json()).toEqual({ error: 'Not found' });
    const form = await fetch(`${base}/api/tickets/STORM-1/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data; boundary=xyz' },
      body: 'garbage',
    });
    expect(form.status).toBe(400);
    expect(await form.text()).toStartWith('{"error":"Invalid form data');
  });

  test('streams a change event when the CLI writes', async () => {
    const abort = new AbortController();
    const response = await fetch(`${base}/api/stream`, { signal: abort.signal });
    if (!response.body) throw new Error('No stream body');
    const received = readUntil(response.body, 'event: change');
    await runCli(store.home, ['add', 'storm', 'Written by the CLI']);
    expect(await received).toContain('event: change\ndata: {}');
    abort.abort();
  }, 15_000);

  test('names the build of the UI on the stream, and again once a new one is in service', async () => {
    const abort = new AbortController();
    const response = await fetch(`${base}/api/stream`, { signal: abort.signal });
    if (!response.body) throw new Error('No stream body');
    const received = readUntil(response.body, /event: version\ndata: \S+\n[^]*event: version\ndata: \S+\n/);
    writeFileSync(join(webDist, 'index.html'), '<div id="app"></div><script src="/assets/next.js"></script>');
    await api('PATCH', '/api/apps/storm', { name: 'STORM' }); // any write tells the open pages
    const versions = [...(await received).matchAll(/event: version\ndata: (\S+)/g)].map((match) => match[1]);
    expect(versions).toHaveLength(2);
    expect(versions[0]).not.toBe(versions[1]);
    abort.abort();
    writeFileSync(join(webDist, 'index.html'), '<div id="app"></div>');
  }, 15_000);

  test('does not follow main unless asked to', async () => {
    expect(await api('GET', '/api/update')).toBeNull();
  });

  test('tells what runs: its version, its build, and nothing that updates it', async () => {
    const { version } = await Bun.file(join(import.meta.dir, '..', 'package.json')).json();
    const [major, minor, patch] = version.split('.').map(Number);
    expect(await api('GET', '/api/about')).toEqual({
      version,
      build: String(major * 10_000 + minor * 100 + patch),
      commit: null,
      updates: null,
    });
    expect(await api('POST', '/api/update')).toBeNull();
  });

  test('tells Stripbay.app which process it is and where it stands with main', async () => {
    expect(await api('GET', '/api/health')).toMatchObject({ ok: true, pid: process.pid, update: null });
  });

  test('lists what the owner last did on the tickets of an app, one he deleted too', async () => {
    await api('POST', '/api/apps', { key: 'moves', name: 'Moves', prefix: 'MOVES' });
    await api('POST', '/api/tickets', { app: 'moves', title: 'Dropped' });
    await api('POST', '/api/tickets', { app: 'moves', title: 'Deleted' });
    await api('PATCH', '/api/tickets/MOVES-1', { status: 'dropped' });
    await api('DELETE', '/api/tickets/MOVES-2');
    const moves = await api<OwnerMove[]>('GET', '/api/apps/moves/moves');
    expect(moves.sort((a, b) => a.ticketId.localeCompare(b.ticketId))).toMatchObject([
      { kind: 'dropped', ticketId: 'MOVES-1', ticketTitle: 'Dropped' },
      { kind: 'deleted', ticketId: 'MOVES-2', ticketTitle: 'Deleted' },
    ]);
    expect((await fetch(`${base}/api/apps/nope/moves`)).status).toBe(404);
    await api('DELETE', '/api/tickets/MOVES-1');
    await api('DELETE', '/api/apps/moves');
  });

  test('lists activity, newest first', async () => {
    const activity = await api<{ title: string; ticketTitle: string }[]>('GET', '/api/activity?limit=2&app=storm');
    expect(activity).toHaveLength(2);
    expect(activity[0]).toMatchObject({ title: 'Created', ticketTitle: 'Written by the CLI' });
  });
});

// Lines the model answers only once the test releases them.
const SLOW = 'slow to rewrite';
let releaseSlow = () => {};
const slowAnswer = new Promise<void>((resolve) => (releaseSlow = resolve));
const SLOW_MOVED = 'slow to rewrite, moved meanwhile';
let releaseMoved = () => {};
const movedAnswer = new Promise<void>((resolve) => (releaseMoved = resolve));

// Rewrites the lines typed in lowercase, in a hurry: it has nothing better than the others.
const fakeRewriter: TicketRewriter = async (draft) => {
  if (draft.text === 'boom') throw new Error('The model is down');
  if (draft.text === SLOW) await slowAnswer;
  if (draft.text === SLOW_MOVED) await movedAnswer;
  if (draft.text.charAt(0) !== draft.text.charAt(0).toLowerCase()) return null;
  const chosen = draft.type ? `, a ${draft.type}` : '';
  const author = draft.author === 'user' ? '' : `, by ${draft.author}`;
  return {
    title: 'Short title',
    body: `About ${draft.app.name}${chosen}${author}: ${citeTickets(draft)}${seen(draft)}`,
    type: 'bug',
    priority: 'high',
    slug: 'short-title',
    tags: draft.tags.filter((tag) => draft.text.includes(tag)),
  };
};

// Says what it was given to read.
const fakeExplainer: CallExplainer = async (brief) => {
  if (brief.request.includes('boom')) throw new Error('The model is down');
  const reason = /refused it: (.*)/.exec(brief.request)?.[1] ?? '';
  const command = /```sh\n(.*)\n```/.exec(brief.request)?.[1] ?? '';
  return {
    summary: `Explains ${brief.tool} for ${brief.ticket.title}`,
    purpose: `Refused for ${reason}: ${command}`,
    risk: '',
    steps: [],
  };
};

// Writes "storm 12" as STORM-12, as the model does with an id dictated without its hyphen.
function citeTickets({ text, apps }: TicketDraft): string {
  const dictated = new RegExp(`\\b(${apps.map((app) => app.prefix).join('|')}) (\\d+)\\b`, 'gi');
  return text.replace(dictated, (_, prefix: string, number: string) => `${prefix.toUpperCase()}-${number}`);
}

// Reads the images as text: the tests send words for pixels.
function seen({ images }: TicketDraft): string {
  return images.map((image) => `, over ${image.type} "${new TextDecoder().decode(image.data)}"`).join('');
}

async function waitForTicket(id: string, done: (ticket: TicketDetail) => boolean): Promise<TicketDetail> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const ticket = await api<TicketDetail>('GET', `/api/tickets/${id}`);
    if (done(ticket)) return ticket;
    await Bun.sleep(10);
  }
  throw new Error(`Ticket ${id} did not change in time`);
}

async function waitForRewrite(id: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const tickets = await api<TicketSummary[]>('GET', '/api/tickets?app=storm');
    if (tickets.find((ticket) => ticket.id === id)?.rewriting === false) return;
    await Bun.sleep(10);
  }
  throw new Error(`Ticket ${id} was not rewritten in time`);
}

async function api<T>(method: string, path: string, body?: object): Promise<T> {
  const response = await fetch(`${base}${path}`, { method, body: body && JSON.stringify(body) });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return JSON.parse(await response.text());
}

// A Claude Code config dir where the session runs.
function runningSession(file: object): string {
  const config = tempDir();
  mkdirSync(join(config, 'sessions'));
  writeFileSync(join(config, 'sessions', 'running.json'), JSON.stringify(file));
  return config;
}

// fetch does not let us forge the Host header, node:http does.
function rawGet(path: string, host: string): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: server.port, path, headers: { Host: host } }, (res) => {
      res.resume();
      resolve({ status: res.statusCode ?? 0 });
    });
    req.on('error', reject);
    req.end();
  });
}

async function readUntil(stream: ReadableStream<Uint8Array>, marker: string | RegExp): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of stream) {
    text += decoder.decode(chunk);
    if (typeof marker === 'string' ? text.includes(marker) : marker.test(text)) break;
  }
  return text;
}

// An agent links the pull request it works in to the ticket, then hands the ticket over: what `stripbay pr` and
// `stripbay done` write, run as runCli runs them.
function handOver(id: string, url: string, sessionId: string | undefined): void {
  const caller = sessionId === undefined ? USER : { ...agent(sessionId), cwd: realpathSync(store.home) };
  writeTx(cli, () => linkPr(cli, id, url, caller, nowIso()));
  addEntry(cli, id, { kind: 'summary', title: 'Shipped' }, caller);
}

// What Stripbay's journal says of a ticket, the latest first.
function journalOf(ticketId: string): { kind: string; title: string; detail: string }[] {
  return listJournal(store, { limit: 500 })
    .filter((entry) => entry.ticketId === ticketId)
    .map(({ kind, title, detail }) => ({ kind, title, detail }));
}
