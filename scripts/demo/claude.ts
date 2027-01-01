#!/usr/bin/env bun
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { openStore } from '../../src/core/db';
import { CLAUDE_MINIMUM } from '../../src/core/doctor';
import { startListening } from '../../src/core/listeners';
import { playChatTurn } from './chat';
import { released } from './holds';
import { cannedRewrite } from './rewrites';
import { appendResumeTranscript, writeLaunchTranscript } from './transcripts';

// The Claude Code of the demo: answers `claude --bg ...`, `claude --bg --resume <session id> ...`,
// `claude agents --json`, `claude stop <id>`, `claude rm <id>`, `claude --version`, `claude auth`, the usage request of
// `claude -p`, Stripbay's own questions to the model (left unanswered, the rewrite of a new ticket after the time a
// model takes, but for the rewrite of a ticket a film typed, as a model would write it, and the conclusion of a
// closed ticket, made of what the ticket says), a side question to a session (answered the same whatever it asks)
// and a turn of the chat (chat.ts) without starting any agent. Alone in a terminal, `claude` asks whether the folder is
// trusted, as the real one does the first time, and keeps the answer in the config of the demo. A launched session is a file in
// $CLAUDE_CONFIG_DIR/sessions, so the demo shows it as running, and does nothing; stopping or removing it deletes the
// file. Its transcript holds its prompt and one answer, on the model and at the effort it was launched with. A resumed
// session gets its file back, the prompt and an answer in its transcript, and listens on its open tickets as a real
// one does once its `stripbay claim` runs again. A film may hold a rewrite or a launch until it shows it (holds.ts).
// Serve the demo with STRIPBAY_CLAUDE pointing here: the real one would start a real agent, whose `stripbay` is the
// owner's.

interface DemoAgent {
  id: string;
  sessionId: string;
  cwd: string;
}

const ASIDE_MS = 2500;
const CONCLUSION_MS = 3500;
// A title that tells something done outside the code, as a model would report it.
const SIDE_EFFECT = /deploy|restart|release|publish|sent|migrat/i;
const REWRITE_MS = 1800;
const ASIDE_ANSWER = `No agent runs in the demo, so nobody read the conversation: this answer is canned.

A real one answers in a few lines, from what its session already holds: why it went that way, what it checked, what \
it left out. It has no tool, and its session is told nothing.`;

const args = Bun.argv.slice(2);
const config =
  process.env.CLAUDE_CONFIG_DIR || fail('The demo claude needs CLAUDE_CONFIG_DIR, where the demo keeps its sessions');
const agentsFile = join(config, 'demo-agents.json');
const sessions = join(config, 'sessions');

if (!args.length) askTrust();
else if (args[0] === '--bg' && args[1] === '--resume' && args[2]) resume(args[2]);
else if (args[0] === '--bg') await start();
else if (args[0] === 'agents' && args[1] === '--json') console.log(JSON.stringify(agents()));
else if (args[0] === 'stop' && args[1]) stop(args[1]);
else if (args[0] === 'rm' && args[1]) remove(args[1]);
else if (args[0] === '-p' && option('--json-schema').includes('"left"')) await conclusion();
else if (args[0] === '-p' && option('--json-schema').includes('"priority"')) await rewrite();
else if (args[0] === '-p' && args.includes('--json-schema')) noAnswer();
else if (args[0] === '-p' && args.includes('--fork-session')) await aside();
else if (args[0] === '-p' && args.includes('--no-session-persistence')) usage();
else if (args[0] === '-p') await chat();
else if (args[0] === 'auth') auth(args[1]);
else if (args[0] === '--version') console.log(`${CLAUDE_MINIMUM} (Claude Code)`);
else fail(`unknown command "${args.join(' ')}"`);

// Kept under the repository the folder is in, as the real one does: here, always the folder itself.
function askTrust(): void {
  const folder = process.cwd();
  if (!confirm(`\n${folder}\n\nDo you trust the files in this folder? (demo)`)) return;
  const file = join(config, '.claude.json');
  const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const projects = { ...state.projects, [folder]: { hasTrustDialogAccepted: true } };
  writeFileSync(file, JSON.stringify({ ...state, projects }));
  console.log('Trusted. You can close this terminal.');
}

// Logged in until `claude auth logout`, run with the CLAUDE_CONFIG_DIR of the demo.
function auth(command: string | undefined): void {
  const loggedOut = join(config, 'demo-logged-out');
  if (command === 'logout') writeFileSync(loggedOut, '');
  else if (command === 'login') rmSync(loggedOut, { force: true });
  else return console.log(JSON.stringify({ loggedIn: !existsSync(loggedOut) }));
  console.log(command === 'login' ? 'Logged in (demo). You can close this terminal.' : 'Logged out (demo).');
}

async function start(): Promise<void> {
  await released(config, 'launch');
  const sessionId = crypto.randomUUID();
  const id = sessionId.slice(0, 8);
  mkdirSync(sessions, { recursive: true });
  // pid 1 always exists, so Stripbay reads the session as alive (see seed-demo.ts).
  const session = { pid: 1, sessionId, cwd: process.cwd(), name: `demo agent ${id}`, status: 'busy', jobId: id };
  writeFileSync(join(sessions, `agent-${id}.json`), JSON.stringify({ ...session, updatedAt: Date.now() }));
  const setup = { model: latestOf(option('--model')), effort: option('--effort') };
  writeLaunchTranscript(join(config, 'projects'), sessionId, session.cwd, setup, promptArg());
  writeFileSync(agentsFile, JSON.stringify([...agents(), { id, sessionId, cwd: session.cwd }]));
  console.log(`backgrounded · ${id} · demo agent`);
}

// The version an alias runs, as the transcript of a real session names it.
function latestOf(alias: string): string {
  return `claude-${alias}-${alias === 'fable' ? '5-2' : alias === 'haiku' ? '5-5' : '5-6'}`;
}

// A session that is not running anymore: under the job id it had, or one made of its session id as for a
// seeded one. Without a prompt, it sits idle and hears nothing, as a real one waits for someone to attach to it.
function resume(sessionId: string): void {
  if (sessionFile((session) => session.sessionId === sessionId)) fail(`The session ${sessionId} is already running`);
  const id = agents().find((agent) => agent.sessionId === sessionId)?.id ?? sessionId.slice(0, 8);
  const prompt = args.includes('--') ? promptArg() : null;
  mkdirSync(sessions, { recursive: true });
  const session = { pid: 1, sessionId, cwd: process.cwd(), status: prompt === null ? 'idle' : 'busy', jobId: id };
  writeFileSync(join(sessions, `agent-${id}.json`), JSON.stringify({ ...session, updatedAt: Date.now() }));
  if (prompt !== null) appendResumeTranscript(join(config, 'projects'), sessionId, session.cwd, prompt);
  if (!agents().some((agent) => agent.id === id))
    writeFileSync(agentsFile, JSON.stringify([...agents(), { id, sessionId, cwd: session.cwd }]));
  if (prompt !== null) listenAgain(sessionId);
  console.log(`backgrounded · ${id} · demo agent`);
}

// The demo keeps its sessions in the `claude` folder of its data: pid 1 signs the tickets of the session a
// claim listens on, as seed-demo.ts does for those that listen. A session resumed listens on all its tickets
// that are not dropped: the approved ones too, for the word the owner woke it up with.
function listenAgain(sessionId: string): void {
  const store = openStore(dirname(config));
  const tickets = store.db
    .query<{ ticket_id: string }, [string]>(
      `SELECT s.ticket_id FROM sessions s JOIN tickets t ON t.id = s.ticket_id
       WHERE s.session_id = ? AND t.status != 'dropped'`,
    )
    .all(sessionId)
    .map((row) => row.ticket_id);
  startListening(store, tickets, sessionId, 1, new Date().toISOString());
  store.db.close();
}

// Launched here or seeded, a background session's file names its job id.
function stop(jobId: string): void {
  const file = sessionFile((session) => session.jobId === jobId);
  if (!file) fail(`No job matching '${jobId}'. Run 'claude agents' to list running sessions.`);
  rmSync(join(sessions, file));
  console.log(`stopped ${jobId}`);
}

// The file of the running session that matches, if any.
function sessionFile(matches: (session: { sessionId?: string; jobId?: string }) => boolean): string | undefined {
  const files = existsSync(sessions) ? readdirSync(sessions).filter((name) => name.endsWith('.json')) : [];
  return files.find((name) => matches(JSON.parse(readFileSync(join(sessions, name), 'utf8'))));
}

// Only a session launched here is listed, running or stopped.
function remove(id: string): void {
  if (!agents().some((agent) => agent.id === id)) fail(`No job matching '${id}'`);
  writeFileSync(agentsFile, JSON.stringify(agents().filter((agent) => agent.id !== id)));
  rmSync(join(sessions, `agent-${id}.json`), { force: true });
  console.log(`removed ${id}`);
}

// A turn of the chat: the session it opens (--session-id) or continues (--resume), its prompt on stdin.
async function chat(): Promise<void> {
  const sessionId = option('--session-id') || option('--resume') || fail('The demo chat needs a session id');
  await playChatTurn(join(config, 'projects'), sessionId, process.cwd(), await Bun.stdin.text());
}

// A Max plan late in its week, without a 5-hour limit: the week goes faster than the clock, Fable does not.
function usage(): void {
  const hour = 3600_000;
  const inHours = (hours: number) => new Date(Date.now() + hours * hour).toISOString();
  const week = inHours(70);
  const rate_limits = {
    five_hour: null,
    seven_day: { utilization: 64, resets_at: week },
    model_scoped: [{ display_name: 'Fable', utilization: 41, resets_at: week }],
  };
  const response = { subtype: 'success', request_id: 'usage', response: { subscription_type: 'max', rate_limits } };
  console.log(JSON.stringify({ type: 'control_response', response }));
}

// A side question to a session: its copy takes a moment, as a real one reads its conversation, then answers.
async function aside(): Promise<void> {
  await Bun.sleep(ASIDE_MS);
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: ASIDE_ANSWER }));
}

// The conclusion of a closed ticket, after the moment a model takes to read it: made of the ticket as Stripbay
// gives it on stdin, the titles its agent journaled that tell a deploy, a restart or a release, the newest first.
async function conclusion(): Promise<void> {
  const ticket = ticketText(await Bun.stdin.text());
  await Bun.sleep(CONCLUSION_MS);
  const titles = (kind: string) =>
    [...ticket.matchAll(new RegExp(`^### (e\\d+) \\S+ \\S+ ${kind} \\(agent\\) (.+)$`, 'gm'))].map(
      ([, ref, title]) => `${title} ${ref}`,
    );
  const effects = [...titles('summary').reverse(), ...titles('solution'), ...titles('progress')]
    .filter((title) => SIDE_EFFECT.test(title))
    .slice(0, 3);
  const structured_output = {
    effects,
    left: ['No model runs in the demo: this conclusion is made of the titles of the timeline'],
  };
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, structured_output }));
}

// The text of the message Stripbay sends on stream-json.
function ticketText(stdin: string): string {
  const { message } = JSON.parse(stdin);
  return message.content.map((block: { text?: string }) => block.text ?? '').join('\n');
}

// A new ticket shows being rewritten for the moment a model takes, and an agent chosen with it waits as long. Only
// a ticket a film typed gets a rewrite (rewrites.ts).
async function rewrite(): Promise<void> {
  const structured_output = cannedRewrite(dirname(config), ticketText(await Bun.stdin.text()));
  if (!(await released(config, 'rewrite'))) await Bun.sleep(REWRITE_MS);
  if (!structured_output) return noAnswer();
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, structured_output }));
}

// A rewrite, a branch name or an explanation the model gave none of: tickets stay as typed, the requests as
// Stripbay wrote them, and branches take the words of the title.
function noAnswer(): void {
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false }));
}

// The prompt comes last, after `--`.
function promptArg(): string {
  return args[args.indexOf('--') + 1] ?? '';
}

// The value of an option, as Stripbay passes it. Empty when it is not given.
function option(name: string): string {
  return args.includes(name) ? (args[args.indexOf(name) + 1] ?? '') : '';
}

function agents(): DemoAgent[] {
  return existsSync(agentsFile) ? JSON.parse(readFileSync(agentsFile, 'utf8')) : [];
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
