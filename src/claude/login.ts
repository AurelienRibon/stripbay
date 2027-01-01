import { tmpdir } from 'node:os';
import { z } from 'zod';
import type { ClaudeLoginReader } from '../core/claude-login';
import { StripbayError } from '../core/errors';
import { claudeBinary, claudeEnv } from './binary';

// Reads the login with `claude auth status`, which asks nothing of the network. Claude Code drops a login that Claude
// refused, but calls one past its end logged in, next to the date it ended. Only a claude.ai login has such a date: an
// API key has none, and neither does any login before Claude Code 2.1.318.
export function claudeLoginReader(): ClaudeLoginReader {
  return async () => {
    const { loggedIn, loginExpiresAt } = await authStatus();
    const ended = loginExpiresAt != null && Date.parse(loginExpiresAt) <= Date.now();
    return loggedIn && !ended ? 'in' : 'out';
  };
}

const TIMEOUT_MS = 10_000;

const AuthStatus = z.object({ loggedIn: z.boolean(), loginExpiresAt: z.string().nullish() });

// Logged out, it exits with 1 and answers all the same.
async function authStatus(): Promise<z.infer<typeof AuthStatus>> {
  const child = Bun.spawn([claudeBinary(), 'auth', 'status', '--json'], {
    cwd: tmpdir(),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: TIMEOUT_MS,
    env: claudeEnv(),
  });
  const [stdout, stderr] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  try {
    return AuthStatus.parse(JSON.parse(stdout));
  } catch {
    const said = `${stdout}\n${stderr}`.trim();
    throw new StripbayError('failed', `Claude Code did not tell whether it is logged in: ${said.split('\n')[0]}`, said);
  }
}
