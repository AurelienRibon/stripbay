import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// A film rendered frame by frame runs slower than the demo's model and agents (film/clock.ts): what they answer after
// a moment would come at once in it. So it holds an answer, and releases it when the film shows it. The demo's
// Claude Code (claude.ts) waits for an answer held, as long as its file is there.

export type HeldAnswer = 'rewrite' | 'launch'; // of a new ticket, and of the agent chosen with it

const POLL_MS = 50;

export function holdAnswer(config: string, answer: HeldAnswer): void {
  mkdirSync(holdsDir(config), { recursive: true });
  writeFileSync(join(holdsDir(config), answer), '');
}

export function releaseAnswer(config: string, answer: HeldAnswer): void {
  rmSync(join(holdsDir(config), answer), { force: true });
}

// Whether the answer was held, once it is released.
export async function released(config: string, answer: HeldAnswer): Promise<boolean> {
  const file = join(holdsDir(config), answer);
  if (!existsSync(file)) return false;
  while (existsSync(file)) await Bun.sleep(POLL_MS);
  return true;
}

function holdsDir(config: string): string {
  return join(config, 'demo-holds');
}
