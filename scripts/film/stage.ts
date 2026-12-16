import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Attachment } from '../../src/core/artifacts';
import type { AgentCaller } from '../../src/core/context';
import { nowIso, openStore, writeTx, type Store } from '../../src/core/db';
import { requestDenied } from '../../src/core/denied';
import { setExplanation } from '../../src/core/explain';
import { addEntry } from '../../src/core/journal';
import { linkPr, type PrSnapshot } from '../../src/core/prs';
import { applyRewrite } from '../../src/core/rewrite';
import { getTicket } from '../../src/core/tickets';
import type { TicketStatus } from '../../src/core/types';
import { demoPrsFile } from '../demo/prs';
import { renderScreenshot } from './mockup';
import { APP, PR, PR_URL, REQUEST, REWRITE, SESSION_NAME, SUMMARY, type Entry } from './story';

// Plays, while the film runs, all that is not the owner: the language model that rewrites the new ticket, the agent
// launched on it, and GitHub. The agent writes in the database as `stripbay` would, and the server shows it within a
// second. GitHub is the JSON file the gh of the demo reads.

export interface Stage {
  setTheScene(): Promise<void>;
  newTicket(): Promise<string>; // the id of the ticket typed in the bar, once it exists
  rewrite(ticketId: string): void;
  nameSession(ticketId: string): void;
  log(ticketId: string, entry: Entry): void;
  askToRun(ticketId: string): void;
  openPr(ticketId: string): Promise<void>;
  handOver(ticketId: string): void;
}

// What the owner did with the other open tickets of Brickwise before the film, so that all it plays stays in its
// frame: the two tickets with an agent at work stay, and the new one joins them.
const OWNER_CLOSED: { id: string; status: TicketStatus }[] = [
  { id: 'BRICK-2', status: 'done' }, // approved: Stripbay merges its pull requests
  { id: 'BRICK-3', status: 'dropped' },
  { id: 'BRICK-4', status: 'done' },
  { id: 'BRICK-5', status: 'done' },
];
const MERGED_ON_GITHUB = { ticketId: 'BRICK-1', url: 'https://github.com/brickwise/app/pull/1175' }; // conflict fixed

const POLL_MS = 50;
const NEW_TICKET_TIMEOUT_MS = 10_000;

// What the film changes in the file of a running Claude Code session.
interface SessionChange {
  name?: string;
  status?: 'idle';
}

const SessionFile = z.looseObject({ sessionId: z.string() });

// `home`: the data of the demo, `url`: its server.
export function openStage(home: string, url: string): Stage {
  const store = openStore(home);
  const agentOf = (ticketId: string) => launchedAgent(store, ticketId);
  let screenshot = '';
  return {
    async setTheScene() {
      await mergeOnGitHub(home, url);
      for (const { id, status } of OWNER_CLOSED) await setStatus(url, id, status);
      screenshot = await renderScreenshot(join(home, 'film-assets'), SUMMARY.screenshot);
    },
    newTicket: () => newTicket(store),
    // As the language model of a real Stripbay would: the demo has none.
    rewrite(ticketId) {
      applyRewrite(store, getTicket(store, ticketId), REWRITE, { title: false, type: true, priority: true });
    },
    // Claude Code titles a session after its first prompt: the claude of the demo gives it a plain name.
    nameSession(ticketId) {
      changeSession(home, agentOf(ticketId).sessionId, { name: SESSION_NAME });
    },
    log(ticketId, entry) {
      addEntry(store, ticketId, entry, agentOf(ticketId));
    },
    askToRun(ticketId) {
      askToRun(store, agentOf(ticketId).sessionId);
    },
    async openPr(ticketId) {
      writePrs(home, { ...readPrs(home), [PR_URL]: PR });
      linkPr(store, ticketId, PR_URL, agentOf(ticketId), nowIso());
      await refreshPrs(url, ticketId);
    },
    // As `stripbay done` does: the summary hands the ticket over, and the session waits for the owner.
    handOver(ticketId) {
      const agent = agentOf(ticketId);
      const { title, body } = SUMMARY;
      const attachments: Attachment[] = [{ type: 'file', path: screenshot, caption: '' }];
      addEntry(store, ticketId, { kind: 'summary', title, body, attachments }, agent);
      changeSession(home, agent.sessionId, { status: 'idle' });
    },
  };
}

// The agent Stripbay launched on the ticket, as it signs what it writes.
function launchedAgent(store: Store, ticketId: string): AgentCaller {
  const row = store.db
    .query<{ session_id: string; cwd: string; branch: string | null }, [string]>(
      'SELECT session_id, cwd, branch FROM sessions WHERE ticket_id = ? ORDER BY first_seen_at DESC LIMIT 1',
    )
    .get(ticketId);
  if (!row) throw new Error(`No agent was launched on ${ticketId}`);
  return { author: 'agent', sessionId: row.session_id, cwd: row.cwd, branch: row.branch, name: SESSION_NAME };
}

// The ticket typed in the bar: the newest of the app with that title.
async function newTicket(store: Store): Promise<string> {
  const deadline = Date.now() + NEW_TICKET_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const row = store.db
      .query<{ id: string }, [string, string]>(
        'SELECT id FROM tickets WHERE app = ? AND title = ? ORDER BY created_at DESC LIMIT 1',
      )
      .get(APP, REWRITE.title);
    if (row) return row.id;
    await Bun.sleep(POLL_MS);
  }
  throw new Error(`"${REWRITE.title}" was not added in ${NEW_TICKET_TIMEOUT_MS} ms`);
}

// Auto mode refuses the command to the session, and a language model explains it to the owner: both at once, so that
// the server never sees the request waiting for an explanation of its own.
function askToRun(store: Store, sessionId: string): void {
  writeTx(store, () => {
    const input = { command: REQUEST.command };
    const request = requestDenied(store, { sessionId, tool: 'Bash', input, reason: REQUEST.reason });
    if (!request) throw new Error('The command was not requested on the ticket');
    setExplanation(store, request.id, REQUEST.explanation);
  });
}

// Its conflict fixed, the pull request was merged on GitHub: the server reads it at once.
async function mergeOnGitHub(home: string, url: string): Promise<void> {
  const prs = readPrs(home);
  const pr = prs[MERGED_ON_GITHUB.url];
  if (!pr) throw new Error(`No demo pull request ${MERGED_ON_GITHUB.url}`);
  const merged: PrSnapshot = { ...pr, state: 'merged', mergeable: 'mergeable', mergeCommit: '9b1e7c4' };
  writePrs(home, { ...prs, [MERGED_ON_GITHUB.url]: merged });
  await refreshPrs(url, MERGED_ON_GITHUB.ticketId);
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
