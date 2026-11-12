#!/usr/bin/env bun
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The Claude Code of the demo: answers `claude --bg ...` and `claude agents --json` without starting any
// agent. A launched session is a file in $CLAUDE_CONFIG_DIR/sessions, so the demo shows it as running, and
// does nothing. Serve the demo with DOCKET_CLAUDE pointing here: the real one would start a real agent,
// whose `docket` is the owner's.

interface DemoAgent {
  id: string;
  sessionId: string;
}

const args = Bun.argv.slice(2);
const config = process.env.CLAUDE_CONFIG_DIR;
if (!config) fail('The demo claude needs CLAUDE_CONFIG_DIR, where the demo keeps its sessions');
const agentsFile = join(config, 'demo-agents.json');

if (args[0] === '--bg') start();
else if (args[0] === 'agents' && args[1] === '--json') console.log(JSON.stringify(agents()));
else fail(`unknown command "${args.join(' ')}"`);

function start(): void {
  const sessionId = crypto.randomUUID();
  const id = sessionId.slice(0, 8);
  const sessions = join(config ?? '', 'sessions');
  mkdirSync(sessions, { recursive: true });
  // pid 1 always exists, so Docket reads the session as alive (see seed-demo.ts).
  const session = { pid: 1, sessionId, cwd: process.cwd(), name: `demo agent ${id}`, status: 'busy' };
  writeFileSync(join(sessions, `agent-${id}.json`), JSON.stringify({ ...session, updatedAt: Date.now() }));
  writeFileSync(agentsFile, JSON.stringify([...agents(), { id, sessionId }]));
  console.log(`backgrounded · ${id} · demo agent`);
}

function agents(): DemoAgent[] {
  return existsSync(agentsFile) ? JSON.parse(readFileSync(agentsFile, 'utf8')) : [];
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
