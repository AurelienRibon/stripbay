import { userInfo } from 'node:os';

// A server that Stripbay.app or launchd starts gets the bare environment of macOS: no bun, no Homebrew, no `stripbay`
// in PATH, no locale, and the agents it launches inherit it. Started outside a shell, the server takes the PATH
// and the locale of the owner's interactive shell. Rejects when the shell does not tell them: the environment
// stays as it is.
export async function takeOwnerShellEnv(env: NodeJS.ProcessEnv = process.env, shell = ownerShell(env)): Promise<void> {
  if (env.SHLVL) return;
  const child = Bun.spawn([shell, '-ilc', `echo ${MARK}; /usr/bin/env`], {
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'ignore',
    timeout: TIMEOUT_MS,
    env,
  });
  const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  const taken = shellEnv(output);
  if (code !== 0 || !taken.PATH) throw new Error(`${shell} did not tell its PATH (exit code ${code})`);
  Object.assign(env, taken);
}

// What the server passes on to what it starts, as `env` printed it after the mark. What the shell wrote while
// starting comes before the mark.
export function shellEnv(output: string): ShellEnv {
  const mark = output.indexOf(MARK);
  if (mark < 0) return {};
  const printed = output.slice(mark + MARK.length).split('\n');
  const taken: ShellEnv = {};
  for (const name of TAKEN) {
    const value = printed.find((line) => line.startsWith(`${name}=`))?.slice(name.length + 1);
    if (value) taken[name] = value;
  }
  return taken;
}

type ShellEnv = Partial<Record<(typeof TAKEN)[number], string>>;

const TAKEN = ['PATH', 'LANG'] as const;
const MARK = '__stripbay_env__';
const TIMEOUT_MS = 5000;

function ownerShell(env: NodeJS.ProcessEnv): string {
  return env.SHELL || userInfo().shell || '/bin/zsh';
}
