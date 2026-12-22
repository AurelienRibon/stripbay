#!/usr/bin/env bun
import { join } from 'node:path';
import { ROOT } from '../src/server/spawn';
import { CommandError, run } from '../src/update/run';

// The checks to pass before a branch is pushed, run together: `bun run check`. Only what failed is printed.

const BUN = process.execPath;
const WEB = join(ROOT, 'web');

// A fresh worktree has no node_modules: the branch's own dependencies go in first. The lockfile is frozen
// as in the update of the server, which would refuse a lockfile out of step with its package.json.
const INSTALLS: Check[] = [
  { name: 'bun install', command: [BUN, 'install', '--frozen-lockfile'], cwd: ROOT },
  { name: 'bun install (web)', command: [BUN, 'install', '--frozen-lockfile'], cwd: WEB },
];
const CHECKS: Check[] = [
  { name: 'bun test', command: [BUN, 'test'], cwd: ROOT },
  { name: 'bun run typecheck', command: [BUN, 'run', 'typecheck'], cwd: ROOT },
  { name: 'bun run typecheck:web', command: [BUN, 'run', 'typecheck:web'], cwd: ROOT },
  { name: 'bunx prettier --check .', command: [BUN, 'x', 'prettier', '--check', '.'], cwd: ROOT },
];

interface Check {
  name: string;
  command: string[];
  cwd: string;
}

interface Failure {
  name: string;
  output: string;
}

await passAll(INSTALLS);
await passAll(CHECKS);
console.log(`${CHECKS.length} checks passed.`);

// Runs them together, prints the failures and exits when there are some.
async function passAll(checks: Check[]): Promise<void> {
  const failures = (await Promise.all(checks.map(failureOf))).filter((failure) => failure !== null);
  for (const failure of failures) console.log(`FAILED: ${failure.name}\n${failure.output}\n`);
  if (failures.length) process.exit(1);
}

async function failureOf(check: Check): Promise<Failure | null> {
  try {
    await run(check.command, check.cwd);
    return null;
  } catch (error) {
    if (error instanceof CommandError) return { name: check.name, output: error.output };
    throw error;
  }
}
