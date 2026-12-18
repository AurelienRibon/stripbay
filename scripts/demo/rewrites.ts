import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TicketRewrite } from '../../src/core/rewrite';

// What the language model of the demo makes of a ticket a film types: the rewrite a real one would give, which the
// stage of the film writes (film/stage.ts) and claude.ts answers with. Any other ticket stays as typed.

// Its rewrite, when the message asking for it ends on a text a film typed.
export function cannedRewrite(home: string, message: string): TicketRewrite | null {
  const found = Object.entries(readRewrites(home)).find(([typed]) => message.endsWith(typed));
  return found?.[1] ?? null;
}

export function planRewrite(home: string, typed: string, rewrite: TicketRewrite): void {
  writeFileSync(rewritesFile(home), JSON.stringify({ ...readRewrites(home), [typed]: rewrite }, null, 2));
}

function readRewrites(home: string): Record<string, TicketRewrite> {
  const file = rewritesFile(home);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

function rewritesFile(home: string): string {
  return join(home, 'demo-rewrites.json');
}
