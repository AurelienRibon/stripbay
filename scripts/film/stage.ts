import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Attachment } from '../../src/core/artifacts';
import { USER, type AgentCaller } from '../../src/core/context';
import { nowIso, openStore, writeTx, type Store } from '../../src/core/db';
import { requestDenied } from '../../src/core/denied';
import { setExplanation } from '../../src/core/explain';
import { addEntry } from '../../src/core/journal';
import { appPins, unpin } from '../../src/core/pins';
import { linkPr, type PrSnapshot } from '../../src/core/prs';
import type { TicketRewrite } from '../../src/core/rewrite';
import { createTicket } from '../../src/core/tickets';
import type { CallExplanation, EventKind, TicketStatus } from '../../src/core/types';
import { demoPrsFile } from '../demo/prs';
import { holdAnswer, releaseAnswer, type HeldAnswer } from '../demo/holds';
import { planRewrite } from '../demo/rewrites';
import { renderScreenshot } from './mockup';

// Plays, while a scene is filmed, all that is not the owner: the language model that rewrites the new ticket, the
// agent launched on it, and GitHub. The agent writes in the database as `stripbay` would, and the server shows it
// within a second. GitHub is the JSON file the gh of the demo reads.

export interface Stage {
  setTheScene(): Promise<void>;
  loopBefore(): Promise<string>; // the id of the ticket the film types, as the loop before left it, in review
  approve(ticketId: string): Promise<void>;
  newTicket(): Promise<string>; // the id of the ticket typed in the bar, once it exists
  hold(answer: HeldAnswer): void; // the model or the agent of the demo keeps it until released (demo/holds.ts)
  release(answer: HeldAnswer): void;
  nameSession(ticketId: string): void;
  log(ticketId: string, entry: Entry): void;
  askToRun(ticketId: string, command: DeniedCommand): void;
  openPr(ticketId: string): Promise<void>;
  handOver(ticketId: string): void;
  passChecks(ticketId: string): Promise<void>;
}

// What the stage plays, in one app of the demo.
export interface Story {
  app: string;
  // The other open tickets of the app, as the owner left them before the scene, so that all it plays stays in its
  // frame. And a pull request merged on GitHub meanwhile.
  closedBefore: { id: string; status: TicketStatus }[];
  mergedOnGitHub: PullRequestOf | null;
  pinsCleared?: boolean; // the owner unpinned what the page of the app kept, for its tickets to have the room
  typed: string; // in the bar, on one line: the title of the ticket until its rewrite
  // What the language model of a real Stripbay makes of the typed ticket, which the model of the demo gives.
  rewrite: TicketRewrite;
  sessionName: string; // what Claude Code titles the session of the agent after its first prompt
  delivery: Delivery | null; // what the agent hands over, none when the film ends before
}

// The pull request the agent opens, and the summary it hands its work over with.
interface Delivery {
  prUrl: string;
  pr: PrSnapshot;
  summary: Summary;
}

interface Summary {
  title: string;
  body: string;
  screenshot: string | null; // the name of the image of the film attached to it (mockup.ts)
}

interface PullRequestOf {
  ticketId: string;
  url: string;
}

export interface Entry {
  kind: Extract<EventKind, 'progress' | 'problem' | 'solution'>;
  title: string;
}

// A command auto mode refuses the agent, and what a language model tells the owner of it.
export interface DeniedCommand {
  command: string;
  reason: string;
  explanation: CallExplanation;
}

const POLL_MS = 50;
const NEW_TICKET_TIMEOUT_MS = 10_000;

// What the film changes in the file of a running Claude Code session.
interface SessionChange {
  name?: string;
  status?: 'idle';
}

const SessionFile = z.looseObject({ sessionId: z.string() });

// `home`: the data of the demo, `url`: its server.
export function openStage(home: string, url: string, story: Story): Stage {
  const store = openStore(home);
  const agentOf = (ticketId: string) => launchedAgent(store, ticketId, story.sessionName);
  let screenshot: string | null = null;
  return {
    async setTheScene() {
      if (story.mergedOnGitHub) await mergeOnGitHub(home, url, story.mergedOnGitHub);
      for (const { id, status } of story.closedBefore) await setStatus(url, id, status);
      if (story.pinsCleared) for (const pin of appPins(store, story.app)) unpin(store, pin.id);
      planRewrite(home, story.typed, story.rewrite);
      const name = story.delivery?.summary.screenshot;
      if (name) screenshot = await renderScreenshot(join(home, 'film-assets'), name);
    },
    // A film that loops starts where it ends, and it ends on the ticket it typed: rewritten, with its pull request,
    // in review until the owner approves it.
    async loopBefore() {
      const { title, body, type, priority, tags } = story.rewrite;
      const { id } = createTicket(store, { app: story.app, title, body, type, priority, tags, status: 'review' }, USER);
      const { prUrl, pr } = deliveryOf(story);
      writePrs(home, { ...readPrs(home), [prUrl]: pr });
      linkPr(store, id, prUrl, USER, nowIso());
      await refreshPrs(url, id);
      return id;
    },
    approve: (ticketId) => setStatus(url, ticketId, 'done'),
    newTicket: () => newTicket(store, story.app, story.typed),
    hold: (answer) => holdAnswer(join(home, 'claude'), answer),
    release: (answer) => releaseAnswer(join(home, 'claude'), answer),
    // Claude Code titles a session after its first prompt: the claude of the demo gives it a plain name.
    nameSession(ticketId) {
      changeSession(home, agentOf(ticketId).sessionId, { name: story.sessionName });
    },
    log(ticketId, entry) {
      addEntry(store, ticketId, entry, agentOf(ticketId));
    },
    askToRun(ticketId, command) {
      askToRun(store, agentOf(ticketId).sessionId, command);
    },
    async openPr(ticketId) {
      const { prUrl, pr } = deliveryOf(story);
      writePrs(home, { ...readPrs(home), [prUrl]: pr });
      linkPr(store, ticketId, prUrl, agentOf(ticketId), nowIso());
      await refreshPrs(url, ticketId);
    },
    // As `stripbay done` does: the summary hands the ticket over, and the session waits for the owner.
    handOver(ticketId) {
      const agent = agentOf(ticketId);
      const { title, body } = deliveryOf(story).summary;
      const attachments: Attachment[] = screenshot ? [{ type: 'file', path: screenshot, caption: '' }] : [];
      addEntry(store, ticketId, { kind: 'summary', title, body, attachments }, agent);
      changeSession(home, agent.sessionId, { status: 'idle' });
    },
    // The CI of its pull request is over, and green.
    async passChecks(ticketId) {
      const { prUrl } = deliveryOf(story);
      const prs = readPrs(home);
      const pr = prs[prUrl];
      if (!pr) throw new Error(`No pull request ${prUrl} was opened`);
      writePrs(home, { ...prs, [prUrl]: { ...pr, checks: 'passing' } });
      await refreshPrs(url, ticketId);
    },
  };
}

function deliveryOf(story: Story): Delivery {
  if (!story.delivery) throw new Error(`The agent of the ${story.app} film hands nothing over`);
  return story.delivery;
}

// The agent Stripbay launched on the ticket, as it signs what it writes.
function launchedAgent(store: Store, ticketId: string, name: string): AgentCaller {
  const row = store.db
    .query<{ session_id: string; cwd: string; branch: string | null }, [string]>(
      'SELECT session_id, cwd, branch FROM sessions WHERE ticket_id = ? ORDER BY first_seen_at DESC LIMIT 1',
    )
    .get(ticketId);
  if (!row) throw new Error(`No agent was launched on ${ticketId}`);
  return { author: 'agent', sessionId: row.session_id, cwd: row.cwd, branch: row.branch, name };
}

// The ticket typed in the bar: the newest of the app with that title.
async function newTicket(store: Store, app: string, title: string): Promise<string> {
  const deadline = Date.now() + NEW_TICKET_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const row = store.db
      .query<{ id: string }, [string, string]>(
        'SELECT id FROM tickets WHERE app = ? AND title = ? ORDER BY created_at DESC LIMIT 1',
      )
      .get(app, title);
    if (row) return row.id;
    await Bun.sleep(POLL_MS);
  }
  throw new Error(`"${title}" was not added in ${NEW_TICKET_TIMEOUT_MS} ms`);
}

// Auto mode refuses the command to the session, and a language model explains it to the owner: both at once, so that
// the server never sees the request waiting for an explanation of its own.
function askToRun(store: Store, sessionId: string, { command, reason, explanation }: DeniedCommand): void {
  writeTx(store, () => {
    const request = requestDenied(store, { sessionId, tool: 'Bash', input: { command }, reason });
    if (!request) throw new Error('The command was not requested on the ticket');
    setExplanation(store, request.id, explanation);
  });
}

// The pull request was merged on GitHub: the server reads it at once.
async function mergeOnGitHub(home: string, url: string, merge: PullRequestOf): Promise<void> {
  const prs = readPrs(home);
  const pr = prs[merge.url];
  if (!pr) throw new Error(`No demo pull request ${merge.url}`);
  const merged: PrSnapshot = { ...pr, state: 'merged', mergeable: 'mergeable', mergeCommit: '9b1e7c4' };
  writePrs(home, { ...prs, [merge.url]: merged });
  await refreshPrs(url, merge.ticketId);
}

// As the page of the ticket asks it of the server.
async function setStatus(url: string, ticketId: string, status: TicketStatus): Promise<void> {
  const response = await fetch(`${url}/api/tickets/${ticketId}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  if (!response.ok) throw new Error(`Could not move ${ticketId} to ${status}: ${await response.text()}`);
}

async function refreshPrs(url: string, ticketId: string): Promise<void> {
  const response = await fetch(`${url}/api/tickets/${ticketId}/prs/refresh`, { method: 'POST' });
  if (!response.ok) throw new Error(`Could not read the pull requests of ${ticketId}: ${await response.text()}`);
}

function changeSession(home: string, sessionId: string, change: SessionChange): void {
  const dir = join(home, 'claude', 'sessions');
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const session = SessionFile.parse(JSON.parse(readFileSync(path, 'utf8')));
    if (session.sessionId !== sessionId) continue;
    writeFileSync(path, JSON.stringify({ ...session, ...change }));
    return;
  }
  throw new Error(`No running session ${sessionId}`);
}

function readPrs(home: string): Record<string, PrSnapshot> {
  return JSON.parse(readFileSync(demoPrsFile(home), 'utf8'));
}

function writePrs(home: string, prs: Record<string, PrSnapshot>): void {
  writeFileSync(demoPrsFile(home), JSON.stringify(prs, null, 2));
}
