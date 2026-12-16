import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { readContextSize } from '../../src/core/agent-context';
import { readAgentSetup } from '../../src/core/agent-setup';
import { transcriptPath } from '../../src/core/transcript-tail';
import type { Store } from '../../src/core/db';
import type { AgentSetup } from '../../src/core/types';
import { isRecord } from '../../src/core/validate';
import type { DemoCommand } from './tickets';

// Claude Code transcripts of the demo sessions, for the conversation panel. Each one is told from the
// session's own journal: it reads the ticket, digs, then says and logs each step it logged, and gets woken
// up by the owner's comments. Written where Claude Code writes them: <projects>/<folder of cwd>/<id>.jsonl.

const MINUTE = 60_000;
// Stripbay reads only that a record opens a turn, not which one.
const TURN = { promptIndex: 1, turnIndex: 1 };
// The context of a session before a word of its own (system prompt, tools, CLAUDE.md), and about what each record
// of its conversation adds to it.
const FIRST_CONTEXT = 18_000;
const RECORD_TOKENS = 1_500;

interface SessionRow {
  session_id: string;
  ticket_id: string;
  cwd: string;
  first_seen_at: string;
  last_seen_at: string;
  title: string;
}

interface EventRow {
  id: number;
  kind: string;
  author: string;
  title: string;
  body: string;
  session_id: string | null;
  created_at: string;
}

type JsonRecord = Record<string, unknown>;

// What a running demo session answers with, and the tokens its context held before the steps its transcript
// tells: a session that worked long before them, else a fresh one.
export interface DemoSetup extends AgentSetup {
  context?: number;
}

// `busy`: the sessions working on a turn right now, whose last tool has no result yet. `woken`: those working
// on a turn a notification just opened, after a rest. `setups`: what each running session answers with. `stoppedOn`: the API error the last turn of a session ended on.
// `background`: what a session left running in the background. `says`: the last words a session wrote.
export function writeTranscripts(
  store: Store,
  projectsDir: string,
  busy: Set<string>,
  woken: Set<string>,
  setups: Map<string, DemoSetup>,
  stoppedOn: Map<string, string>,
  background: Map<string, DemoCommand>,
  says: Map<string, string>,
): void {
  const sessions = store.db
    .query<SessionRow, []>(
      `SELECT s.session_id, s.ticket_id, s.cwd, s.first_seen_at, s.last_seen_at, t.title
       FROM sessions s JOIN tickets t ON t.id = s.ticket_id`,
    )
    .all();
  for (const session of sessions) {
    const path = transcriptPath(projectsDir, session.session_id, session.cwd);
    const id = session.session_id;
    const setup = setups.get(id);
    const records = closeTurns(
      [
        ...transcript(store, session, busy.has(id), woken.has(id), background.get(id), says.get(id)).map(
          (record, index) => answeredWith(record, setup, (setup?.context ?? FIRST_CONTEXT) + index * RECORD_TOKENS),
        ),
        ...outage(session, stoppedOn.get(id)),
      ],
      busy.has(id) || woken.has(id),
    );
    const lines = records.map((record) =>
      JSON.stringify({ sessionId: session.session_id, cwd: session.cwd, ...record }),
    );
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${lines.join('\n')}\n`);
  }
}

// An agent the demo claude launched: its prompt, and one answer on the model and at the effort it was launched with.
export function writeLaunchTranscript(
  projectsDir: string,
  sessionId: string,
  cwd: string,
  setup: AgentSetup,
  text: string,
): void {
  const path = transcriptPath(projectsDir, sessionId, cwd);
  const records = [prompt(Date.now(), text), answeredWith(reply(Date.now(), 'On it.'), setup, FIRST_CONTEXT)];
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
}

// What the demo claude adds to the conversation of a session it resumes: the prompt, and an answer on the
// model and at the effort of its last one.
export function appendResumeTranscript(projectsDir: string, sessionId: string, cwd: string, text: string): void {
  const setup = readAgentSetup(projectsDir, sessionId, cwd) ?? undefined;
  const context = (readContextSize(projectsDir, sessionId, cwd) ?? FIRST_CONTEXT) + 2 * RECORD_TOKENS;
  const records = [
    prompt(Date.now(), text),
    answeredWith(reply(Date.now(), 'Back: I start listening again.'), setup, context),
  ];
  const lines = records.map((record) => JSON.stringify({ sessionId, cwd, ...record }));
  appendFileSync(transcriptPath(projectsDir, sessionId, cwd), `${lines.join('\n')}\n`);
}

// Its monitor expired during an outage: the turn that would have started it again failed.
function outage(session: SessionRow, error: string | undefined): JsonRecord[] {
  if (!error) return [];
  const at = Date.parse(session.last_seen_at) + 30 * MINUTE;
  return [notification(at, 'Monitor expired after 30m with no events delivered'), apiError(at + 1_000, error)];
}

function transcript(
  store: Store,
  session: SessionRow,
  busy: boolean,
  woken: boolean,
  background: DemoCommand | undefined,
  says: string | undefined,
): JsonRecord[] {
  const id = session.ticket_id;
  const start = Date.parse(session.first_seen_at) - 3 * MINUTE;
  const events = store.db
    .query<EventRow, [string, string, string]>(
      `SELECT id, kind, author, title, body, session_id, created_at FROM events
       WHERE ticket_id = ? AND created_at BETWEEN ? AND ? ORDER BY id`,
    )
    .all(id, new Date(start).toISOString(), session.last_seen_at);
  const records = [
    prompt(
      start,
      `<command-name>/stripbay</command-name>\n<command-args>Work on ${id} (${session.title}). It is already claimed for you.</command-args>`,
    ),
    skill(start),
    reply(start + 5_000, 'I read the ticket and its timeline before touching the code.'),
    ...tool(
      start + 10_000,
      'Bash',
      { command: `stripbay show ${id}`, description: 'Show the ticket and its timeline' },
      `${id} ${session.title}\n…`,
    ),
    ...tool(
      start + 40_000,
      'Bash',
      { command: 'git log --oneline -3', description: 'Look at the recent commits' },
      '4f2a91c Release 2.4.0\n9b07d3e Bump dependencies\n1c5e8aa Fix the settings screen',
    ),
    ...tool(
      start + 70_000,
      'Bash',
      { command: 'bun test', description: 'Run the existing tests' },
      '41 pass\n2 fail\nerror: script "test" exited with code 1',
      true,
    ),
    ...events.flatMap((event) => eventRecords(id, event, session.session_id)),
  ];
  if (background) records.push(...backgroundCommand(Date.parse(session.last_seen_at) + MINUTE, background));
  if (busy) records.push(...lastMinutes(session.cwd, says));
  else if (says) records.push(reply(Date.parse(session.last_seen_at) + 2 * MINUTE, says));
  if (woken) records.push(notification(Date.now() - 20_000, 'Background command "Build the app" completed'));
  return records;
}

// Claude Code closes a turn a moment after its last record: before the prompt or the notification that opens
// the next one, and at the end unless the session works on its last one.
function closeTurns(records: JsonRecord[], working: boolean): JsonRecord[] {
  const closed = records.flatMap((record, index) => {
    const previous = records[index - 1];
    return previous && isRecord(record.turnPosition) ? [turnEnd(previous), record] : [record];
  });
  const last = records.at(-1);
  return last && !working ? [...closed, turnEnd(last)] : closed;
}

function turnEnd(after: JsonRecord): JsonRecord {
  const at = Date.parse(typeof after.timestamp === 'string' ? after.timestamp : '') + 3_000;
  return { type: 'system', subtype: 'turn_duration', timestamp: iso(at) };
}

// What a busy session did in its last minutes, up to the tool it runs now: the ticker of its ticket shows them.
// `says`: what it wrote before that tool.
function lastMinutes(cwd: string, says: string | undefined): JsonRecord[] {
  const now = Date.now();
  const file = `${cwd}/src/app.ts`;
  return [
    ...tool(now - 6 * MINUTE, 'Grep', { pattern: 'onLaunch', path: `${cwd}/src` }, 'src/app.ts'),
    ...tool(now - 5 * MINUTE, 'Read', { file_path: file }, '…'),
    thought(now - 3 * MINUTE, 14_000),
    ...tool(
      now - 2 * MINUTE,
      'Edit',
      { file_path: file, old_string: '…', new_string: '…' },
      'The file has been updated.',
    ),
    ...(says ? [reply(now - 1.5 * MINUTE, says)] : []),
    ...tool(now - MINUTE, 'Bash', { command: 'bun test', description: 'Run the test suite' }, null),
  ];
}

// A command sent to the background: its result holds the id of its task, and nothing tells it ended.
function backgroundCommand(at: number, { command, description }: DemoCommand): JsonRecord[] {
  const taskId = `b${at.toString(36)}`;
  const input = { command, description, run_in_background: true };
  return tool(at, 'Bash', input, `Command running in background with ID: ${taskId}.`).map((record) =>
    record.type === 'user'
      ? { ...record, toolUseResult: { stdout: '', stderr: '', backgroundTaskId: taskId } }
      : record,
  );
}

// What the session wrote on the ticket it also said, then logged; the owner's words woke it up.
function eventRecords(id: string, event: EventRow, sessionId: string): JsonRecord[] {
  const at = Date.parse(event.created_at);
  if (event.author === 'user' && event.kind === 'comment') {
    return [notification(at + 20_000, `Monitor event: "${id} answer from the owner"`)];
  }
  if (event.session_id !== sessionId || event.kind === 'system') return [];
  const command = `stripbay ${event.kind === 'summary' ? 'done' : 'log'} ${id} ${event.kind} "${event.title}"`;
  const said = event.body ? `${event.title}.\n\n${event.body}` : `${event.title}.`;
  return [
    reply(at - 30_000, said),
    ...tool(
      at - 5_000,
      'Bash',
      { command, description: 'Journal the step on the ticket' },
      `Logged ${event.kind} #${event.id} on ${id}`,
    ),
  ];
}

// A prompt and a notification open a turn, marked with its place among the turns.
function prompt(at: number, text: string): JsonRecord {
  return {
    type: 'user',
    timestamp: iso(at),
    origin: { kind: 'human' },
    turnPosition: TURN,
    message: { role: 'user', content: text },
  };
}

// Text Claude Code injects, which the panel skips.
function skill(at: number): JsonRecord {
  const content = [{ type: 'text', text: 'Base directory for this skill: ~/.claude/skills/stripbay' }];
  return { type: 'user', timestamp: iso(at), isMeta: true, message: { role: 'user', content } };
}

function reply(at: number, text: string): JsonRecord {
  return { type: 'assistant', timestamp: iso(at), message: { role: 'assistant', content: [{ type: 'text', text }] } };
}

// An error of the API that ends a turn, as Claude Code writes it: an answer of its own, flagged.
function apiError(at: number, text: string): JsonRecord {
  return {
    ...reply(at, text),
    message: { role: 'assistant', model: '<synthetic>', content: [{ type: 'text', text }] },
    isApiErrorMessage: true,
  };
}

// Claude Code keeps how long the model thought, not what.
function thought(at: number, ms: number): JsonRecord {
  const content = [{ type: 'thinking', thinking: '', signature: 'demo' }];
  return { type: 'assistant', timestamp: iso(at), thinkingDurationMs: ms, message: { role: 'assistant', content } };
}

function notification(at: number, summary: string): JsonRecord {
  const text = `<task-notification>\n<summary>${summary}</summary>\n</task-notification>`;
  return {
    type: 'user',
    timestamp: iso(at),
    origin: { kind: 'task-notification' },
    turnPosition: TURN,
    message: { role: 'user', content: text },
  };
}

// A call and its result; a null output leaves the tool running.
function tool(at: number, name: string, input: JsonRecord, output: string | null, error = false): JsonRecord[] {
  const id = `toolu_${at.toString(36)}${name}`;
  const call = {
    type: 'assistant',
    timestamp: iso(at),
    message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] },
  };
  if (output === null) return [call];
  const result = { type: 'tool_result', tool_use_id: id, content: output, is_error: error };
  return [call, { type: 'user', timestamp: iso(at + 2_000), message: { role: 'user', content: [result] } }];
}

// Claude Code records on each answer the model and effort it was made with, and the tokens it was sent, most
// of them read from the cache.
function answeredWith(record: JsonRecord, setup: AgentSetup | undefined, context: number): JsonRecord {
  if (!setup || record.type !== 'assistant' || !isRecord(record.message)) return record;
  const usage = { input_tokens: 3, cache_read_input_tokens: context - 3, output_tokens: 400 };
  return { ...record, effort: setup.effort, message: { ...record.message, model: setup.model, usage } };
}

function iso(at: number): string {
  return new Date(at).toISOString();
}
