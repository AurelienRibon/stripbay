import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../../src/server/spawn';

// The `stripbay` command of the film `agents`: the real one, run on the data of its demo as the session of Claude Code
// in its terminal would, from the folder of the app.

export interface AgentCli {
  // What the command printed, once it is over. A claim stays open, as the session then listens on its ticket: what it
  // printed first.
  run(args: string[]): Promise<string>;
  close(): void; // the session leaves
}

// Where the film runs: `home` is the $STRIPBAY_HOME of its demo, `url` its server, `cwd` the folder of the app.
interface Place {
  home: string;
  url: string;
  cwd: string;
}

const SESSION = { sessionId: '5d1f0c3a-7b52-4e0e-9a63-2f4c8e1b7d90', name: 'deck-binder-page' };

export function openAgentCli({ home, url, cwd }: Place): AgentCli {
  writeSession(home, cwd);
  const start = (args: string[]) =>
    Bun.spawn([process.execPath, join(ROOT, 'src/cli/main.ts'), ...args], {
      cwd,
      env: { ...process.env, ...agentEnv(home, url) },
      stdout: 'pipe',
      stderr: 'pipe',
    });
  const claims: ReturnType<typeof start>[] = [];
  return {
    async run(args) {
      const command = start(args);
      const listens = args[0] === 'claim';
      if (listens) claims.push(command);
      const said = await (listens ? firstPrint(command.stdout) : new Response(command.stdout).text());
      if (!said) throw new Error(`stripbay ${args.join(' ')} failed: ${await new Response(command.stderr).text()}`);
      return said;
    },
    close() {
      for (const claim of claims) claim.kill('SIGINT');
    },
  };
}

async function firstPrint(stdout: ReadableStream<Uint8Array>): Promise<string> {
  const { value } = await stdout.getReader().read();
  return new TextDecoder().decode(value);
}

// Claude Code keeps a file per running session: pid 1 always exists, so this one reads as running (seed-demo.ts).
function writeSession(home: string, cwd: string): void {
  const session = { pid: 1, ...SESSION, cwd, status: 'busy', jobId: null, updatedAt: Date.now() };
  writeFileSync(join(home, 'claude/sessions/terminal.json'), JSON.stringify(session));
}

// The server of the demo runs its agents and its GitHub: the command is told of the same ones.
function agentEnv(home: string, url: string): Record<string, string> {
  return {
    CLAUDE_CODE_SESSION_ID: SESSION.sessionId,
    CLAUDE_CONFIG_DIR: join(home, 'claude'),
    STRIPBAY_HOME: home,
    STRIPBAY_PORT: new URL(url).port,
    STRIPBAY_GH: join(ROOT, 'scripts/demo/gh.ts'),
    STRIPBAY_CLAUDE: join(ROOT, 'scripts/demo/claude.ts'),
  };
}
