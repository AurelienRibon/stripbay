import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { setAgentPresets } from '../src/core/agent-presets';
import { createApp } from '../src/core/apps';
import { askAside, followUpAside, setAsideAnswer } from '../src/core/asides';
import type { Attachment } from '../src/core/artifacts';
import { claimTicket } from '../src/core/claim';
import { conclusionsToWrite } from '../src/core/conclude';
import { requestConclusion, saveConclusion } from '../src/core/conclusions';
import { STRIPBAY, USER, type AgentCaller, type Caller } from '../src/core/context';
import { nowIso, openStore, type Store } from '../src/core/db';
import { insertEvent, listEvents } from '../src/core/events';
import { addEntry } from '../src/core/journal';
import type { LiveMap } from '../src/core/live';
import { syncPrs } from '../src/core/pr-sync';
import { pinArtifact } from '../src/core/pins';
import { linkPr } from '../src/core/prs';
import { requestDenied } from '../src/core/denied';
import { setExplanation } from '../src/core/explain';
import { handleRequest, openRequests } from '../src/core/requests';
import { finishRewrite } from '../src/core/rewrite';
import { scheduleTicket } from '../src/core/schedule';
import { createTicket, setStatus } from '../src/core/tickets';
import { setWaiting } from '../src/core/waiting';
import type { AgentLaunch, ConclusionContent, TicketSchedule } from '../src/core/types';
import { prHost } from '../src/git/pr-host';
import { makeAssets, type AssetName } from './demo/assets';
import { seedChatHistory } from './demo/chat-history';
import { seedJournal } from './demo/journal';
import { DEMO_PRS, demoPrsFile } from './demo/prs';
import {
  DEMO_APPS,
  DEMO_SESSIONS,
  DEMO_TICKETS,
  UNTRACKED_SESSIONS,
  projectDir,
  type DemoCommand,
  type DemoTicket,
  type Step,
} from './demo/tickets';
import { writeTranscripts, type DemoSetup } from './demo/transcripts';

// Wipes $STRIPBAY_HOME and fills it with demo data to develop and screenshot the web UI:
//   STRIPBAY_HOME=/tmp/stripbay-demo bun scripts/seed-demo.ts [--empty]
// --empty leaves it as on a first launch, without an app: the welcome page shows.
// Fake running Claude Code sessions go to $STRIPBAY_HOME/claude: serve with CLAUDE_CONFIG_DIR pointing there.

const NO_LIVE: LiveMap = new Map();

// The presets of the launcher: more than a row of three.
const DEMO_PRESETS: AgentLaunch[] = [
  { model: 'sonnet', effort: 'medium' },
  { model: 'opus', effort: 'high' },
  { model: 'opus', effort: 'xhigh' },
  { model: 'fable', effort: 'high' },
  { model: 'fable', effort: 'max' },
];
// What the owner kept on the pages of the apps, by artifact name: the latest of each, pinned as it was attached.
const DEMO_PINS = ['anomaly-report.html', 'brick-anomaly.png', 'storm-chart-after.png', 'chart-fix.mp4', 'PR #214'];
const DEMO_GH = join(import.meta.dir, 'demo/gh.ts');
const DEMO_GLAB = join(import.meta.dir, 'demo/glab.ts');
const DEMO_CLAUDE = join(import.meta.dir, 'demo/claude.ts');

// A ticket's creation (step null) or one of its steps, at the time it is pretended to happen.
interface Action {
  spec: DemoTicket;
  step: Step | null;
  at: number;
}

const home = demoHome();
reset(home);
const store = openStore(home);
if (Bun.argv.includes('--empty')) leaveEmpty();
const asset = await makeAssets(join(home, 'seed-assets'));
for (const app of DEMO_APPS) createApp(store, app);
// Folders of no machine, for the pages to show: written past the check of createApp, which wants them there.
for (const app of DEMO_APPS) {
  store.db.run('UPDATE apps SET paths = ? WHERE key = ?', [JSON.stringify([projectDir(app.key)]), app.key]);
}

// Replaying every step in time order keeps event ids chronological across tickets, as in real use.
const ids = new Map<DemoTicket, string>();
const actions = DEMO_TICKETS.flatMap(schedule).sort((a, b) => a.at - b.at);
for (const action of actions) play(store, action, ids, asset);
seedJournal(store); // backdated: before the pull requests read now journal anything
await readDemoPrs(store);
for (const id of ids.values()) alignDates(store, id);
seedConclusions(store, ids);
pinDemoArtifacts(store);
setAgentPresets(store, DEMO_PRESETS);
writeLiveSessions(join(home, 'claude', 'sessions'));
writeTranscripts(
  store,
  join(home, 'claude', 'projects'),
  busySessions(),
  wokenSessions(),
  sessionSetups(),
  stoppedSessions(),
  backgroundCommands(),
  lastWords(),
);
markListening(store);
seedChatHistory(store, join(home, 'claude', 'projects'));

console.log(`Seeded ${DEMO_TICKETS.length} tickets in ${home}. Serve them with:
  STRIPBAY_HOME=${home} CLAUDE_CONFIG_DIR=${join(home, 'claude')} STRIPBAY_GH=${DEMO_GH} STRIPBAY_GLAB=${DEMO_GLAB} \\
    STRIPBAY_CLAUDE=${DEMO_CLAUDE} STRIPBAY_PORT=7879 stripbay serve`);

// Creation at `ageHours` ago, the last step at `lastMinutesAgo`, the others in between at uneven gaps.
function schedule(spec: DemoTicket): Action[] {
  const now = Date.now();
  const end = now - spec.lastMinutesAgo * 60_000;
  const start = Math.min(now - spec.ageHours * 3_600_000, end);
  const times = spread(start, end, spec.steps.length + 1);
  return [null, ...spec.steps].map((step, index) => ({ spec, step, at: times[index] ?? end }));
}

// Runs the action, then dates the events it wrote.
function play(store: Store, action: Action, ids: Map<DemoTicket, string>, asset: (name: AssetName) => string): void {
  const before = store.db.query<{ id: number }, []>('SELECT coalesce(max(id), 0) AS id FROM events').get()?.id ?? 0;
  const { spec, step } = action;
  if (step === null) {
    const { app, title, type, priority, body, tags, status } = spec;
    const creator = spec.createdBy ? agent(spec.createdBy) : USER;
    const { id } = createTicket(store, { app, title, type, priority, body, tags, status }, creator);
    finishRewrite(store, id); // written with care already, and a demo server with a key would rewrite them all
    ids.set(spec, id);
  } else {
    const id = ids.get(spec);
    if (!id) throw new Error(`"${spec.title}" has a step before its creation`);
    runStep(store, id, step, asset);
  }
  const at = new Date(action.at).toISOString();
  store.db.run('UPDATE events SET created_at = ? WHERE id > ?', [at, before]);
  if (step?.do === 'wait') store.db.run('UPDATE tickets SET waiting_since = ? WHERE id = ?', [at, ids.get(spec) ?? '']);
}

function runStep(store: Store, id: string, step: Step, asset: (name: AssetName) => string): void {
  if (step.do === 'claim') claimTicket(store, id, agent(step.by), NO_LIVE);
  else if (step.do === 'status') setStatus(store, id, step.status, caller(step.by), step.note);
  else if (step.do === 'pr') linkPr(store, id, step.url, agent(step.by), nowIso());
  else if (step.do === 'handle') handleLastRequest(store, id, step);
  else if (step.do === 'denied') requestDeniedCommand(store, step);
  else if (step.do === 'wait') setWaiting(store, id, step.reason, USER);
  else if (step.do === 'schedule') scheduleTicket(store, id, scheduleIn(step.inDays), USER);
  else if (step.do === 'aside') setAsideAnswer(store, askAside(store, id, { title: step.question }).id, step.answer);
  else if (step.do === 'follow-up') followUp(store, id, step.question, step.answer);
  else if (step.do === 'conclude')
    return; // once the ticket has its dates and its pull requests their state
  else if (step.do === 'news')
    insertEvent(store, id, { kind: 'system', title: step.title, body: step.url }, STRIPBAY, nowIso());
  else {
    const attachments: Attachment[] = [
      ...(step.files ?? []).map(([name, caption]): Attachment => ({ type: 'file', path: asset(name), caption })),
      ...(step.links ?? []).map(([url, label]): Attachment => ({ type: 'link', url, label })),
    ];
    addEntry(store, id, { kind: step.kind, title: step.title, body: step.body, attachments }, caller(step.by));
  }
}

// The request Stripbay makes when auto mode refuses a command to the session, on the ticket it holds.
function requestDeniedCommand(store: Store, step: Extract<Step, { do: 'denied' }>): void {
  const { sessionId } = agent(step.by);
  const request = requestDenied(store, {
    sessionId,
    tool: 'Bash',
    input: { command: step.command },
    reason: step.reason,
  });
  if (request) setExplanation(store, request.id, step.explanation);
}

// The owner digs into the last answer he got on the side, in its thread.
function followUp(store: Store, id: string, question: string, answer: string): void {
  const asked = listEvents(store, id).findLast((event) => event.aside !== null);
  if (!asked) throw new Error(`${id} has no side question to follow up on`);
  setAsideAnswer(store, followUpAside(store, asked.id, { title: question }).id, answer);
}

// The owner's answer is a comment written as the request ends, at the same time, as the server writes it.
function handleLastRequest(store: Store, id: string, step: Extract<Step, { do: 'handle' }>): void {
  const request = openRequests(store, id).at(-1);
  if (!request) throw new Error(`${id} has no open request to handle`);
  const answer = step.answer ? addEntry(store, id, { kind: 'comment', title: step.answer }, USER) : null;
  handleRequest(store, request.id, caller(step.by), step.note, step.verdict, answer?.createdAt);
}

// Reads every demo pull request once through the demo gh and glab, as the server does every minute: the approved
// tickets get their merges, or the reason their pull request cannot be merged.
async function readDemoPrs(store: Store): Promise<void> {
  writeFileSync(demoPrsFile(store.home), JSON.stringify(DEMO_PRS, null, 2));
  process.env.STRIPBAY_GH = DEMO_GH;
  process.env.STRIPBAY_GLAB = DEMO_GLAB;
  process.env.STRIPBAY_HOME = store.home;
  await syncPrs(store, prHost(), Object.keys(DEMO_PRS));
}

// The conclusions the demo tells, as written from the tickets as they stand. The other closed tickets have none,
// as tickets closed before Stripbay wrote them: each offers to write its own.
function seedConclusions(store: Store, ids: Map<DemoTicket, string>): void {
  store.db.run('DELETE FROM conclusions');
  for (const [spec, id] of ids) {
    const step = spec.steps.find((step) => step.do === 'conclude');
    if (!step) continue;
    requestConclusion(store, id);
    const due = conclusionsToWrite(store, NO_LIVE).find((conclusion) => conclusion.ticketId === id);
    if (!due) throw new Error(`${id} is not closed as done: it has no conclusion`);
    const content = withSummaryRef(store, id, step.content);
    saveConclusion(store, id, due.basis, { content }, nowIso());
  }
}

// "{summary}" becomes the id of the last summary of the ticket, as a model cites the entry that tells a line.
function withSummaryRef(store: Store, ticketId: string, content: ConclusionContent): ConclusionContent {
  const row = store.db
    .query<{ id: number }, [string]>(`SELECT max(id) AS id FROM events WHERE ticket_id = ? AND kind = 'summary'`)
    .get(ticketId);
  const cite = (text: string) => text.replaceAll('{summary}', row ? `e${row.id}` : '').trim();
  return { effects: content.effects.map(cite), left: content.left.map(cite) };
}

function pinDemoArtifacts(store: Store): void {
  const artifacts = DEMO_PINS.map((name) => {
    const row = store.db
      .query<{ id: number }, [string]>('SELECT id FROM artifacts WHERE name = ? ORDER BY id DESC LIMIT 1')
      .get(name);
    if (!row) throw new Error(`No demo artifact named "${name}" to pin`);
    return row.id;
  });
  for (const id of artifacts.sort((a, b) => a - b)) pinArtifact(store, id);
  store.db.run('UPDATE pins SET created_at = (SELECT created_at FROM artifacts WHERE artifacts.id = pins.artifact_id)');
}

// The ticket, artifact and session dates follow the (backdated) events.
function alignDates(store: Store, ticketId: string): void {
  store.db.run(
    `UPDATE artifacts SET created_at = (SELECT created_at FROM events WHERE events.id = artifacts.event_id)
     WHERE ticket_id = ?`,
    [ticketId],
  );
  store.db.run(
    `UPDATE tickets SET
       created_at = (SELECT min(created_at) FROM events WHERE ticket_id = tickets.id),
       updated_at = (SELECT max(created_at) FROM events WHERE ticket_id = tickets.id),
       closed_at = CASE WHEN closed_at IS NULL THEN NULL
                   ELSE (SELECT max(created_at) FROM events WHERE ticket_id = tickets.id) END
     WHERE id = ?`,
    [ticketId],
  );
  store.db.run(
    `UPDATE sessions SET
       first_seen_at = coalesce((SELECT min(created_at) FROM events e
         WHERE e.ticket_id = sessions.ticket_id AND e.session_id = sessions.session_id), first_seen_at),
       last_seen_at = coalesce((SELECT max(created_at) FROM events e
         WHERE e.ticket_id = sessions.ticket_id AND e.session_id = sessions.session_id), last_seen_at)
     WHERE ticket_id = ?`,
    [ticketId],
  );
}

// Claude Code writes one <pid>.json per running session. pid 1 always exists (kill(1, 0) answers EPERM,
// which Stripbay reads as alive), so these sessions look live for as long as the files exist. The sessions
// of tickets run in the background, as Stripbay launches them (the demo claude stops them), the others in a
// terminal.
function writeLiveSessions(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const tracked = Object.entries(DEMO_SESSIONS).flatMap(([key, session]) => {
    if (!session.live) return [];
    const id = sessionId(key);
    return [
      { sessionId: id, name: session.name, cwd: projectDir(session.app), status: session.live, jobId: id.slice(0, 8) },
    ];
  });
  const untracked = UNTRACKED_SESSIONS.map((session) => ({ ...session, cwd: projectDir(session.dir), jobId: null }));
  [...tracked, ...untracked].forEach((session, index) => {
    const { sessionId, cwd, name, status, jobId } = session;
    const file = { pid: 1, sessionId, cwd, name, status, jobId };
    writeFileSync(
      join(dir, `${90001 + index}.json`),
      JSON.stringify({ ...file, updatedAt: Date.now() - index * 47_000 }),
    );
  });
}

// A `stripbay claim` signs the tickets it listens on with its pid: pid 1 again, so these sessions hear the
// owner on their open tickets for as long as the demo lasts. It told its session the ticket up to its last start
// (its move to doing): the owner's words before it are delivered.
function markListening(store: Store): void {
  const listening = Object.entries(DEMO_SESSIONS).flatMap(([key, session]) =>
    session.listening ? [sessionId(key)] : [],
  );
  store.db
    .query(
      `UPDATE sessions SET listener_pid = 1 WHERE session_id IN (SELECT value FROM json_each(?))
         AND ticket_id IN (SELECT id FROM tickets WHERE status NOT IN ('done', 'dropped'))`,
    )
    .run(JSON.stringify(listening));
  store.db.run(
    `UPDATE sessions SET seen_event = coalesce((SELECT max(id) FROM events e WHERE e.ticket_id = sessions.ticket_id
       AND e.session_id = sessions.session_id AND e.kind = 'system' AND e.title LIKE 'Status: % → doing'), 0)
     WHERE listener_pid = 1`,
  );
}

function busySessions(): Set<string> {
  return new Set(
    Object.entries(DEMO_SESSIONS).flatMap(([key, session]) =>
      session.live === 'busy' && !session.woken ? [sessionId(key)] : [],
    ),
  );
}

function wokenSessions(): Set<string> {
  return new Set(Object.entries(DEMO_SESSIONS).flatMap(([key, session]) => (session.woken ? [sessionId(key)] : [])));
}

// The model, effort and past context of the running sessions, told by their transcripts.
function sessionSetups(): Map<string, DemoSetup> {
  return new Map(
    Object.entries(DEMO_SESSIONS).flatMap(([key, { setup, context }]) =>
      setup ? [[sessionId(key), { ...setup, context }]] : [],
    ),
  );
}

// The API error the last turn of some running sessions ended on, told by their transcripts too.
function stoppedSessions(): Map<string, string> {
  return new Map(
    Object.entries(DEMO_SESSIONS).flatMap(([key, session]) =>
      session.stoppedOn ? [[sessionId(key), session.stoppedOn]] : [],
    ),
  );
}

// What some running sessions left running in the background, told by their transcripts too.
function backgroundCommands(): Map<string, DemoCommand> {
  return new Map(
    Object.entries(DEMO_SESSIONS).flatMap(([key, session]) =>
      session.background ? [[sessionId(key), session.background]] : [],
    ),
  );
}

// The last words some running sessions wrote in their conversation.
function lastWords(): Map<string, string> {
  return new Map(
    Object.entries(DEMO_SESSIONS).flatMap(([key, session]) => (session.says ? [[sessionId(key), session.says]] : [])),
  );
}

function agent(key: string): AgentCaller {
  const session = DEMO_SESSIONS[key];
  if (!session) throw new Error(`Unknown demo session "${key}"`);
  return {
    author: 'agent',
    sessionId: sessionId(key),
    cwd: projectDir(session.app),
    branch: session.branch,
    name: session.name,
  };
}

function caller(key: string | undefined): Caller {
  return key ? agent(key) : USER;
}

// At 09:00 on the machine's clock, with the agent set in Settings: as the owner schedules from the ticket.
function scheduleIn(days: number): TicketSchedule {
  const start = new Date();
  start.setDate(start.getDate() + days);
  start.setHours(9, 0, 0, 0);
  return { startAt: start.toISOString(), agent: { model: 'opus', effort: 'xhigh' } };
}

// Stable, UUID-shaped session ids, so links to sessions survive a reseed.
function sessionId(key: string): string {
  const hex = new Bun.CryptoHasher('md5').update(key).digest('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join('-');
}

// `count` instants from start to end, with uneven gaps like real work.
function spread(start: number, end: number, count: number): number[] {
  if (count <= 1) return [start];
  const gaps = Array.from({ length: count - 1 }, (_, index) => 0.4 + ((index * 7919) % 13) / 8);
  const total = gaps.reduce((sum, gap) => sum + gap, 0);
  let at = start;
  return [start, ...gaps.map((gap) => (at += ((end - start) * gap) / total))];
}

function demoHome(): string {
  const value = process.env.STRIPBAY_HOME;
  if (!value)
    fail('Set STRIPBAY_HOME to a scratch directory (it is wiped), for example STRIPBAY_HOME=/tmp/stripbay-demo');
  const dir = resolve(value);
  if (dir === resolve(homedir(), '.stripbay')) fail('Refusing to wipe the real data dir ~/.stripbay');
  return dir;
}

// No app, no ticket, no pull request: the gh of the demo still answers, logged in.
function leaveEmpty(): never {
  writeFileSync(demoPrsFile(home), '{}');
  console.log(`Emptied ${home}: no app yet.`);
  process.exit(0);
}

function reset(dir: string): void {
  for (const name of [
    'stripbay.db',
    'stripbay.db-wal',
    'stripbay.db-shm',
    'artifacts',
    'pins',
    'chat',
    'claude',
    'seed-assets',
  ]) {
    rmSync(join(dir, name), { recursive: true, force: true });
  }
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
