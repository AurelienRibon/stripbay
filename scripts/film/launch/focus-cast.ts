import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { updateApp } from '../../../src/core/apps';
import { claimTicket } from '../../../src/core/claim';
import { STRIPBAY, USER, type AgentCaller } from '../../../src/core/context';
import { nowIso, openStore, writeTx, type Store } from '../../../src/core/db';
import { addEntry } from '../../../src/core/journal';
import { startListening } from '../../../src/core/listeners';
import type { LiveMap } from '../../../src/core/live';
import { linkPr, type PrSnapshot } from '../../../src/core/prs';
import { handleRequest, openRequests } from '../../../src/core/requests';
import { finishRewrite } from '../../../src/core/rewrite';
import { createTicket, getTicket, setStatus } from '../../../src/core/tickets';
import { demoPrsFile, NEW_PR } from '../../demo/prs';
import { projectDir } from '../../demo/tickets';
import { writeLaunchTranscript } from '../../demo/transcripts';
import { FOCUS_TICKETS, type FocusTicket } from './focus-tickets';

// Fills STORM with the tickets of the film `focus`, each one at work with an agent of its own, and plays those agents
// while it is shot: they write in the database as `stripbay` would, and the server shows it within a second.

export interface FocusCast {
  idOf(ticket: FocusTicket): string;
  takes(ticket: FocusTicket): void; // its agent claims it
  handsOver(ticket: FocusTicket, summary: string): void;
  asks(ticket: FocusTicket, question: { title: string; body: string }): void;
  takesOnceAnswered(ticket: FocusTicket): Promise<void>; // before the page shows it in Todo
  merges(ticket: FocusTicket): Promise<void>; // its CI is over, and green: Stripbay merges it
}

const APP = 'storm';
const PULLS = 'https://github.com/storm-app/storm/pull';
const NO_LIVE: LiveMap = new Map();
const MINUTE = 60_000;
const DAY = 24 * 60; // in minutes
// Approved that many minutes before the film: what calls the owner in STORM as the demo is seeded (a question, a
// request, an agent stopped on an error), for one ticket alone to call in it, and one in review, for the room it takes.
const APPROVED = [
  { id: 'STORM-7', minutesAgo: 24 },
  { id: 'STORM-9', minutesAgo: 38 },
  { id: 'STORM-10', minutesAgo: 44 },
  { id: 'STORM-4', minutesAgo: 57 },
];
const REQUEST_ALLOWED = 31;
const ANSWER_TIMEOUT_MS = 30_000;

const PrsFile = z.record(z.string(), z.custom<PrSnapshot>());

export async function openFocusCast(home: string, url: string): Promise<FocusCast> {
  const store = openStore(home);
  updateApp(store, APP, { manualMerge: false }); // Stripbay merges its pull requests by itself
  const agents = new Map(FOCUS_TICKETS.flatMap((ticket, index) => startAgent(home, ticket, index)));
  const agentOf = (ticket: FocusTicket) => found(agents, ticket);
  const ids = new Map(FOCUS_TICKETS.map((ticket) => [ticket, writeTicket(store, ticket, agents.get(ticket))]));
  const idOf = (ticket: FocusTicket) => found(ids, ticket);
  for (const ticket of FOCUS_TICKETS) if (ticket.pr) writePr(home, ticket, 'pending');
  writeTx(store, () => {
    approveSome(store);
    for (const [ticket, id] of ids) bringUpToDate(store, id, ticket, agents.get(ticket));
  });
  for (const ticket of FOCUS_TICKETS) if (ticket.pr) await readPrs(url, idOf(ticket));
  return {
    idOf,
    takes: (ticket) => claim(store, idOf(ticket), agentOf(ticket)),
    handsOver(ticket, title) {
      addEntry(store, idOf(ticket), { kind: 'summary', title }, agentOf(ticket));
    },
    asks(ticket, question) {
      addEntry(store, idOf(ticket), { kind: 'question', ...question }, agentOf(ticket));
    },
    async takesOnceAnswered(ticket) {
      await answered(store, idOf(ticket));
      claim(store, idOf(ticket), agentOf(ticket));
    },
    async merges(ticket) {
      writePr(home, ticket, 'passing');
      await readPrs(url, idOf(ticket));
    },
  };
}

function approveSome(store: Store): void {
  for (const { id, minutesAgo } of APPROVED) {
    pretend(store, REQUEST_ALLOWED, () => {
      for (const request of openRequests(store, id)) handleRequest(store, request.id, USER, '', 'allowed');
    });
    pretend(store, minutesAgo + 5, () => setStatus(store, id, 'review', STRIPBAY));
    pretend(store, minutesAgo, () => setStatus(store, id, 'done', USER));
    alignDates(store, id);
  }
}

// Written the day before, by the owner or by an agent that came across it.
function writeTicket(store: Store, ticket: FocusTicket, agent: AgentCaller | undefined): string {
  const { title, type, priority, tags, body, minutesAgo } = ticket;
  const status = ticket.status === 'backlog' ? 'backlog' : 'todo';
  return writeTx(store, () => {
    let id = '';
    pretend(store, DAY + minutesAgo, () => {
      id = createTicket(store, { app: APP, title, type, priority, tags, body, status }, agent ? USER : FINDER).id;
    });
    finishRewrite(store, id); // written with care already
    alignDates(store, id);
    return id;
  });
}

// The ticket as it stands when the film starts, its last change a few minutes old.
function bringUpToDate(store: Store, id: string, ticket: FocusTicket, agent: AgentCaller | undefined): void {
  if (!agent || ticket.status === 'todo') return;
  const { minutesAgo, owner, steps = [], pr } = ticket;
  pretend(store, minutesAgo + 30, () => claim(store, id, agent));
  pretend(store, minutesAgo + 4, () => {
    for (const title of steps) addEntry(store, id, { kind: 'progress', title }, agent);
    if (pr) linkPr(store, id, prUrl(ticket), agent, nowIso());
    if (ticket.status === 'done') setStatus(store, id, 'review', agent);
    if (owner) setStatus(store, id, owner.on, agent);
  });
  pretend(store, minutesAgo, () => {
    if (ticket.status === 'done') setStatus(store, id, 'done', USER);
    if (!owner) return;
    addEntry(store, id, { kind: 'comment', title: owner.words }, USER);
    if (owner.on === 'doing') return;
    setStatus(store, id, 'todo', USER);
    claim(store, id, agent);
  });
  alignDates(store, id, minutesAgo);
}

// What is written meanwhile dates from that long ago.
function pretend(store: Store, minutesAgo: number, write: () => void): void {
  const before = store.db.query<{ id: number }, []>('SELECT coalesce(max(id), 0) AS id FROM events').get()?.id ?? 0;
  write();
  store.db.query('UPDATE events SET created_at = ? WHERE id > ?').run(isoAgo(minutesAgo), before);
}

// The dates of the ticket follow those of its events.
function alignDates(store: Store, id: string, minutesAgo?: number): void {
  const dated = (pick: 'min' | 'max') => `(SELECT ${pick}(created_at) FROM events WHERE ticket_id = tickets.id)`;
  store.db
    .query(
      `UPDATE tickets SET created_at = ${dated('min')}, updated_at = coalesce(?, ${dated('max')}),
         closed_at = CASE WHEN closed_at IS NULL THEN NULL ELSE ${dated('max')} END
       WHERE id = ?`,
    )
    .run(minutesAgo === undefined ? null : isoAgo(minutesAgo), id);
}

function claim(store: Store, id: string, agent: AgentCaller): void {
  claimTicket(store, id, agent, NO_LIVE);
  startListening(store, [id], agent.sessionId, 1, nowIso()); // pid 1 always lives (scripts/seed-demo.ts)
}

// The owner's answer moves the ticket to Todo.
async function answered(store: Store, id: string): Promise<void> {
  const deadline = performance.now() + ANSWER_TIMEOUT_MS;
  while (getTicket(store, id).status !== 'todo') {
    if (performance.now() > deadline) throw new Error(`${id} was not answered in ${ANSWER_TIMEOUT_MS} ms`);
    await Bun.sleep(1);
  }
}

// The agent of the ticket, running: its session file, and a transcript that tells its model.
function startAgent(home: string, ticket: FocusTicket, index: number): [FocusTicket, AgentCaller][] {
  if (!ticket.agent) return [];
  const agent = agentNamed(index + 1, ticket.title.toLowerCase());
  const { sessionId, cwd, name } = agent;
  const claude = join(home, 'claude');
  const session = { pid: 1, sessionId, cwd, name, status: 'busy', jobId: sessionId.slice(-8), updatedAt: Date.now() };
  writeFileSync(join(claude, 'sessions', `focus-${index}.json`), JSON.stringify(session));
  writeLaunchTranscript(join(claude, 'projects'), sessionId, cwd, ticket.agent, 'Work on the ticket.');
  return [[ticket, agent]];
}

function agentNamed(number: number, name: string): AgentCaller {
  const sessionId = `f0c05000-0000-4000-8000-${String(number).padStart(12, '0')}`;
  return { author: 'agent', sessionId, cwd: projectDir(APP), branch: null, name: `${APP} - ${name}` };
}

const FINDER = agentNamed(0, 'review of the app before 2.5');

function writePr(home: string, ticket: FocusTicket, checks: PrSnapshot['checks']): void {
  const path = demoPrsFile(home);
  const prs = PrsFile.parse(JSON.parse(readFileSync(path, 'utf8')));
  const pr: PrSnapshot = { ...NEW_PR, title: ticket.title, headBranch: `storm-pr-${ticket.pr}`, checks };
  writeFileSync(path, JSON.stringify({ ...prs, [prUrl(ticket)]: pr }, null, 2));
}

function prUrl(ticket: FocusTicket): string {
  return `${PULLS}/${ticket.pr}`;
}

// The server reads the pull requests of the ticket on GitHub at once.
async function readPrs(url: string, ticketId: string): Promise<void> {
  const response = await fetch(`${url}/api/tickets/${ticketId}/prs/refresh`, { method: 'POST' });
  if (!response.ok) throw new Error(`Could not read the pull requests of ${ticketId}: ${await response.text()}`);
}

function isoAgo(minutes: number): string {
  return new Date(Date.now() - minutes * MINUTE).toISOString();
}

function found<T>(map: ReadonlyMap<FocusTicket, T>, ticket: FocusTicket): T {
  const value = map.get(ticket);
  if (value === undefined) throw new Error(`"${ticket.title}" is not of the film, or has no agent`);
  return value;
}
