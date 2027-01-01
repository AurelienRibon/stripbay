import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { z } from 'zod';
import { StripbayError } from '../core/errors';
import type { AgentLauncher } from '../core/launch';
import { isAlive } from '../core/live';
import { makeRepository } from '../git/repository';
import { agentWorktree } from '../git/worktree';
import { claudeBinary, claudeEnv } from './binary';
import { sessionSettings } from './session-settings';
import { trustReader } from './trust';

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
// turn: close to a quarter of the context it starts with. A question goes through `stripbay blocked`, and Stripbay
// notifies the owner itself.
const UNUSED_TOOLS = [
  'AskUserQuestion',
  'ScheduleWakeup',
  'Workflow',
  'ReportFindings',
  'SendFeedback',
  'PushNotification',
];

// `serverUrl`: where the hooks of the sessions reach the Stripbay server, which asks the owner about the calls
// auto mode refuses them (hooks.ts).
export function claudeLauncher(serverUrl: string): AgentLauncher {
  // Auto mode: nobody is there to answer a permission prompt, Claude Code judges each action itself, allowing
  // what the instructions of the app allow.
  const unattended = (instructions: string) => [...AUTO_MODE, '--settings', sessionSettings(serverUrl, instructions)];
  return {
    repository: makeRepository,
    trust: trustReader(),
    worktree: agentWorktree,
    async launch(request) {
      const options = ['--model', request.model, '--effort', request.effort, ...unattended(request.instructions)];
      const args = ['--bg', ...options, '--disallowedTools', ...UNUSED_TOOLS, '--', request.prompt];
      const jobId = startedJob(await claude(args, request.cwd));
      return sessionIdOf(jobId, request.cwd);
    },
    // A background session wakes up in the folder it was launched in, with the options it was started with,
    // instructions included, and any option given starts a copy of it instead. One that only ran in a terminal has
    // none saved, and goes on unattended like a launched one, in `cwd`. Without a prompt, it sits idle.
    async resume({ sessionId, cwd, prompt, instructions }) {
      const options = (await keptInBackground(sessionId, cwd)) ? [] : unattended(instructions);
      const told = prompt === null ? [] : ['--', prompt];
      const jobId = startedJob(await claude(['--bg', '--resume', sessionId, ...options, ...told], cwd));
      if ((await sessionIdOf(jobId, cwd)) === sessionId) return jobId;
      await claude(['rm', jobId], homedir());
      throw new StripbayError('failed', 'Claude Code started a copy of the session instead of resuming it: removed');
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
    throw new StripbayError('failed', `Claude Code started no background session: ${firstLine(output)}`, output);
  }
  return jobId;
}

async function exited(jobId: string, pid: number): Promise<void> {
  const deadline = Date.now() + ENDS_WITHIN_MS;
  while (isAlive(pid)) {
    if (Date.now() > deadline) {
      throw new StripbayError('failed', `Claude Code stopped the session ${jobId}, but its process ${pid} still runs`);
    }
    await Bun.sleep(ALIVE_EVERY_MS);
  }
}

// Whether Claude Code has the session among its background ones, running or over, to wake it up in the folder it
// was launched in. Once that folder is gone (the worktree of a merged ticket), Claude Code refuses it as an untrusted
// workspace: the session leaves the list, its conversation kept, and resumes as one of a terminal does, model included.
async function keptInBackground(sessionId: string, cwd: string): Promise<boolean> {
  const job = (await listAgents(['--all'], cwd)).find((agent) => agent.sessionId === sessionId && agent.id);
  if (!job?.id) return false;
  if (existsSync(job.cwd)) return true;
  await claude(['rm', job.id], homedir());
  return false;
}

// `claude --bg` prints a short job id; `claude agents --json` maps it to the session id, once the session
// is listed.
async function sessionIdOf(jobId: string, cwd: string): Promise<string> {
  const deadline = Date.now() + LISTED_WITHIN_MS;
  for (;;) {
    const sessionId = (await listAgents([], cwd)).find((agent) => agent.id === jobId)?.sessionId;
    if (sessionId) return sessionId;
    if (Date.now() > deadline) {
      throw new StripbayError('failed', `Claude Code started the session ${jobId} but does not list it`);
    }
    await Bun.sleep(LIST_EVERY_MS);
  }
}

// The running sessions, and with `--all` the background ones that are over. Interactive sessions are listed
// too, without a job id.
async function listAgents(options: string[], cwd: string): Promise<Agent[]> {
  return Agents.parse(JSON.parse(await claude(['agents', '--json', ...options], cwd)));
}

const Agents = z.array(z.object({ id: z.string().optional(), sessionId: z.string(), cwd: z.string() }));
type Agent = z.infer<typeof Agents>[number];

// Rejects with Claude Code's own message, but for a folder the owner has not trusted yet: Claude Code names the
// worktree of the agent there, while the owner answers for the app.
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
    if (said.startsWith('Workspace not trusted')) throw new StripbayError('conflict', NOT_TRUSTED);
    throw new StripbayError('failed', said, `${stdout}\n${stderr}`.trim());
  }
  return stdout;
}

const NOT_TRUSTED =
  'Claude Code does not trust the folder of this app yet: the page of the app in Stripbay shows how to allow it';

function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}
