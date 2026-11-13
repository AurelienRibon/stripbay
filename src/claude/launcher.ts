import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { DocketError } from '../core/errors';
import type { AgentLauncher, LaunchRequest } from '../core/launch';
import { agentWorktree } from '../git/worktree';

// Starts agents as Claude Code background sessions (`claude --bg`): they run on the owner's Claude login,
// outlive this server, and `claude attach <id>` or `claude --resume <session id>` joins one while it works.
// `claude stop <id>` ends one and keeps its conversation, `claude rm <id>` also takes it out of the list of
// background sessions.
// Binary: $DOCKET_CLAUDE, else `claude` in PATH, else where its installers put it (a LaunchAgent has a
// bare PATH).

const KNOWN_PATHS = [join(homedir(), '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
const TIMEOUT_MS = 30_000;
const LISTED_WITHIN_MS = 5000;
const LIST_EVERY_MS = 250;
// Tools of no use to a session nobody sits in front of. Their definitions would be read again at each
// turn: close to a quarter of the context it starts with. A question goes through `docket ask`, and Docket
// notifies the owner itself.
const UNUSED_TOOLS = [
  'AskUserQuestion',
  'ScheduleWakeup',
  'Workflow',
  'ReportFindings',
  'SendFeedback',
  'PushNotification',
];

export function claudeLauncher(): AgentLauncher {
  return {
    worktree: agentWorktree,
    async launch(request) {
      const started = await claude(startArgs(request), request.cwd);
      const jobId = /^backgrounded · (\S+)/m.exec(started)?.[1];
      if (!jobId) throw new DocketError('failed', `Claude Code started no background session: ${firstLine(started)}`);
      return sessionIdOf(jobId, request.cwd);
    },
    async stop(jobId) {
      await claude(['stop', jobId], homedir());
    },
    async remove(sessionId) {
      const jobId = (await listAgents(['--all'], homedir())).find((agent) => agent.sessionId === sessionId)?.id;
      if (jobId) await claude(['rm', jobId], homedir());
    },
  };
}

// Auto mode: nobody is there to answer a permission prompt, Claude Code judges each action itself.
function startArgs(request: LaunchRequest): string[] {
  const options = ['--model', request.model, '--effort', request.effort, '--permission-mode', 'auto'];
  return ['--bg', ...options, '--disallowedTools', ...UNUSED_TOOLS, '--', request.prompt];
}

// `claude --bg` prints a short job id; `claude agents --json` maps it to the session id, once the session
// is listed.
async function sessionIdOf(jobId: string, cwd: string): Promise<string> {
  const deadline = Date.now() + LISTED_WITHIN_MS;
  for (;;) {
    const sessionId = (await listAgents([], cwd)).find((agent) => agent.id === jobId)?.sessionId;
    if (sessionId) return sessionId;
    if (Date.now() > deadline) {
      throw new DocketError('failed', `Claude Code started the session ${jobId} but does not list it`);
    }
    await Bun.sleep(LIST_EVERY_MS);
  }
}

// The running sessions, and with `--all` the background ones that are over. Interactive sessions are listed
// too, without a job id.
async function listAgents(options: string[], cwd: string): Promise<Agent[]> {
  return Agents.parse(JSON.parse(await claude(['agents', '--json', ...options], cwd)));
}

const Agents = z.array(z.object({ id: z.string().optional(), sessionId: z.string() }));
type Agent = z.infer<typeof Agents>[number];

// Rejects with Claude Code's own message ("Workspace not trusted. Run `claude` in ... once").
async function claude(args: string[], cwd: string): Promise<string> {
  const binary = process.env.DOCKET_CLAUDE || Bun.which('claude') || KNOWN_PATHS.find((path) => existsSync(path));
  if (!binary) throw new DocketError('failed', 'Claude Code (claude) is not installed: Docket launches agents with it');
  const child = Bun.spawn([binary, ...args], {
    cwd,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: TIMEOUT_MS,
    env: launchEnv(),
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) {
    throw new DocketError('failed', firstLine(stderr) || firstLine(stdout) || `claude failed with code ${code}`);
  }
  return stdout;
}

// Only what Claude Code needs to find the owner's login: an API key in the environment would be billed
// instead of the plan.
function launchEnv(): Record<string, string | undefined> {
  const { HOME, PATH, USER, LANG, CLAUDE_CONFIG_DIR } = process.env;
  return { HOME, PATH, USER, LANG, CLAUDE_CONFIG_DIR };
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}
