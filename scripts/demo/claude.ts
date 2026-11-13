#!/usr/bin/env bun
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeLaunchTranscript } from './transcripts';

// The Claude Code of the demo: answers `claude --bg ...`, `claude agents --json`, `claude stop <id>` and
// `claude rm <id>` without starting any agent. A launched session is a file in $CLAUDE_CONFIG_DIR/sessions, so
// the demo shows it as running, and does nothing; stopping or removing it deletes the file. Its transcript
// holds one answer, on the model and at the effort it was launched with. Serve the demo with
// DOCKET_CLAUDE pointing here: the real one would start a real agent, whose `docket` is the owner's.

interface DemoAgent {
  id: string;
  sessionId: string;
}

const args = Bun.argv.slice(2);
const config =
  process.env.CLAUDE_CONFIG_DIR || fail('The demo claude needs CLAUDE_CONFIG_DIR, where the demo keeps its sessions');
const agentsFile = join(config, 'demo-agents.json');
const sessions = join(config, 'sessions');

if (args[0] === '--bg') start();
else if (args[0] === 'agents' && args[1] === '--json') console.log(JSON.stringify(agents()));
else if (args[0] === 'stop' && args[1]) stop(args[1]);
else if (args[0] === 'rm' && args[1]) remove(args[1]);
else fail(`unknown command "${args.join(' ')}"`);

function start(): void {
  const sessionId = crypto.randomUUID();
  const id = sessionId.slice(0, 8);
  mkdirSync(sessions, { recursive: true });
  // pid 1 always exists, so Docket reads the session as alive (see seed-demo.ts).
  const session = { pid: 1, sessionId, cwd: process.cwd(), name: `demo agent ${id}`, status: 'busy', jobId: id };
  writeFileSync(join(sessions, `agent-${id}.json`), JSON.stringify({ ...session, updatedAt: Date.now() }));
  const setup = { model: option('--model'), effort: option('--effort') };
  writeLaunchTranscript(join(config, 'projects'), sessionId, session.cwd, setup);
  writeFileSync(agentsFile, JSON.stringify([...agents(), { id, sessionId }]));
  console.log(`backgrounded · ${id} · demo agent`);
}

// Launched here or seeded, a background session's file names its job id.
function stop(jobId: string): void {
  const files = existsSync(sessions) ? readdirSync(sessions).filter((name) => name.endsWith('.json')) : [];
  const file = files.find((name) => JSON.parse(readFileSync(join(sessions, name), 'utf8')).jobId === jobId);
  if (!file) fail(`No job matching '${jobId}'. Run 'claude agents' to list running sessions.`);
  rmSync(join(sessions, file));
  console.log(`stopped ${jobId}`);
}

// Only a session launched here is listed, running or stopped.
function remove(id: string): void {
  if (!agents().some((agent) => agent.id === id)) fail(`No job matching '${id}'`);
  writeFileSync(agentsFile, JSON.stringify(agents().filter((agent) => agent.id !== id)));
  rmSync(join(sessions, `agent-${id}.json`), { force: true });
  console.log(`removed ${id}`);
}

// The value of `--model` or `--effort`, as the launcher passes them. Only the demo reads them back.
function option(name: string): string {
  return args[args.indexOf(name) + 1] ?? '';
}

function agents(): DemoAgent[] {
  return existsSync(agentsFile) ? JSON.parse(readFileSync(agentsFile, 'utf8')) : [];
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
