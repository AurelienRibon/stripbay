#!/usr/bin/env bun
import { ROOT } from '../src/server/spawn';
import { CommandError, run } from '../src/update/run';

// The checks to pass before each commit, run together: `bun run check`. Only what failed is printed.

const BUN = process.execPath;
const CHECKS: Check[] = [
  { name: 'bun test', command: [BUN, 'test'] },
  { name: 'bun run typecheck', command: [BUN, 'run', 'typecheck'] },
  { name: 'bun run typecheck:web', command: [BUN, 'run', 'typecheck:web'] },
  { name: 'bunx prettier --check .', command: [BUN, 'x', 'prettier', '--check', '.'] },
];

interface Check {
  name: string;
  command: string[];
}

interface Failure {
  name: string;
  output: string;
}

const failures = (await Promise.all(CHECKS.map(failureOf))).filter((failure) => failure !== null);
for (const failure of failures) console.log(`FAILED: ${failure.name}\n${failure.output}\n`);
if (failures.length) process.exit(1);
console.log(`${CHECKS.length} checks passed.`);

async function failureOf(check: Check): Promise<Failure | null> {
  try {
    await run(check.command, ROOT);
    return null;
  } catch (error) {
    if (error instanceof CommandError) return { name: check.name, output: error.output };
    throw error;
  }
}
