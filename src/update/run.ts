import { dirname } from 'node:path';

const TIMEOUT_MS = 5 * 60_000;

// A LaunchAgent has a bare PATH: the running bun and Homebrew (git credential helpers) are added to it.
const PATH = [dirname(process.execPath), '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH ?? ''].join(':');

// Runs a command and returns its output. Rejects with the last line it wrote, which is where tools say
// what went wrong.
export async function run(command: string[], cwd: string, env: Record<string, string> = {}): Promise<string> {
  return spawned(command, cwd, env, TIMEOUT_MS);
}

// The same, for a command that takes as long as it takes: a build, Apple's notarization.
export async function runLong(command: string[], cwd: string): Promise<string> {
  return spawned(command, cwd, {}, undefined);
}

export class CommandError extends Error {
  readonly output: string; // all the command wrote

  constructor(message: string, output: string) {
    super(message);
    this.output = output;
  }
}

async function spawned(
  command: string[],
  cwd: string,
  env: Record<string, string>,
  timeout: number | undefined,
): Promise<string> {
  const child = Bun.spawn(command, {
    cwd,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout,
    env: { ...process.env, PATH, GIT_TERMINAL_PROMPT: '0', ...env },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code === 0) return stdout;
  const output = `${stdout}\n${stderr}`.trim();
  const said = output.split('\n').at(-1)?.trim();
  throw new CommandError(said || `${command.slice(0, 2).join(' ')} failed with code ${code}`, output);
}
