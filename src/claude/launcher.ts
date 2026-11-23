import { homedir } from 'node:os';
import { z } from 'zod';
import { DocketError } from '../core/errors';
import type { AgentLauncher } from '../core/launch';
import { isAlive } from '../core/live';
import { agentWorktree } from '../git/worktree';
import { claudeBinary, claudeEnv } from './binary';
import { sessionSettings } from './session-settings';

// Starts agents as Claude Code background sessions (`claude --bg`): they run on the owner's Claude login,
// outlive this server, and `claude attach <id>` or `claude --resume <session id>` joins one while it works.
// `claude stop <id>` ends one and keeps its conversation, `claude --bg --resume <session id>` continues it
// under the same id once its process has exited, `claude rm <id>` takes it out of the list of background sessions.

const TIMEOUT_MS = 30_000;
const LISTED_WITHIN_MS = 5000;
const LIST_EVERY_MS = 250;
// A stopped session takes a second or two to exit, more with a long conversation.
const ENDS_WITHIN_MS = 10_000;
const ALIVE_EVERY_MS = 100;
const AUTO_MODE = ['--permission-mode', 'auto'];
// Tools of no use to a session nobody sits in front of. Their definitions would be read again at each
// turn: close to a quarter of the context it starts with. A question goes through `docket blocked`, and Docket
// notifies the owner itself.
const UNUSED_TOOLS = [
  'AskUserQuestion',
  'ScheduleWakeup',
  'Workflow',
  'ReportFindings',
  'SendFeedback',
  'PushNotification',
];

// `serverUrl`: where the hooks of the sessions reach the Docket server, which asks the owner about the calls
// auto mode refuses them (hooks.ts).
export function claudeLauncher(serverUrl: string): AgentLauncher {
  // Auto mode: nobody is there to answer a permission prompt, Claude Code judges each action itself, allowing
  // what the owner allowed the agents of the app.
  const unattended = (permissions: string[]) => [...AUTO_MODE, '--settings', sessionSettings(serverUrl, permissions)];
  return {
    worktree: agentWorktree,
    async launch(request) {
      const options = ['--model', request.model, '--effort', request.effort, ...unattended(request.permissions)];
      const args = ['--bg', ...options, '--disallowedTools', ...UNUSED_TOOLS, '--', request.prompt];
      const jobId = startedJob(await claude(args, request.cwd));
      return sessionIdOf(jobId, request.cwd);
    },
    // A background session wakes up with the options it was started with, permissions included, and any option
    // given starts a copy of it instead. One that only ran in a terminal has none saved, and goes on unattended
    // like a launched one.
    async resume({ sessionId, cwd, prompt, permissions }) {
      const options = (await isBackground(sessionId, cwd)) ? [] : unattended(permissions);
      const jobId = startedJob(await claude(['--bg', '--resume', sessionId, ...options, '--', prompt], cwd));
      if ((await sessionIdOf(jobId, cwd)) === sessionId) return;
      await claude(['rm', jobId], homedir());
      throw new DocketError('failed', 'Claude Code started a copy of the session instead of resuming it: removed');
    },
    // `claude stop` answers while the process still runs, and resumed before it is gone, the session would start
    // a copy of itself.
    async stop(jobId, pid) {
      await claude(['stop', jobId], homedir());
      await exited(jobId, pid);
    },
    async remove(sessionId) {
      const jobId = (await listAgents(['--all'], homedir())).find((agent) => agent.sessionId === sessionId)?.id;
      if (jobId) await claude(['rm', jobId], homedir());
    },
  };
}

function startedJob(output: string): string {
  const jobId = /^backgrounded · (\S+)/m.exec(output)?.[1];
  if (!jobId) {
    throw new DocketError('failed', `Claude Code started no background session: ${firstLine(output)}`, output);
  }
  return jobId;
}

async function exited(jobId: string, pid: number): Promise<void> {
  const deadline = Date.now() + ENDS_WITHIN_MS;
  while (isAlive(pid)) {
    if (Date.now() > deadline) {
      throw new DocketError('failed', `Claude Code stopped the session ${jobId}, but its process ${pid} still runs`);
    }
    await Bun.sleep(ALIVE_EVERY_MS);
  }
}

// Whether Claude Code has the session among its background ones, running or over.
async function isBackground(sessionId: string, cwd: string): Promise<boolean> {
  return (await listAgents(['--all'], cwd)).some((agent) => agent.sessionId === sessionId && agent.id !== undefined);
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
  const child = Bun.spawn([claudeBinary(), ...args], {
    cwd,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: TIMEOUT_MS,
    env: claudeEnv(),
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) {
    const said = firstLine(stderr) || firstLine(stdout) || `claude failed with code ${code}`;
    throw new DocketError('failed', said, `${stdout}\n${stderr}`.trim());
  }
  return stdout;
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}
