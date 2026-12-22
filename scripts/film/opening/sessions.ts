import { randomOf } from './curves';
import type { OpeningTicket } from './types';

// What a session of Claude Code prints in its terminal while it works on a ticket: made up, but of the kind one sees.

export type LineKind = 'asked' | 'said' | 'call' | 'result' | 'added' | 'removed' | 'error';

export interface Line {
  at: number; // when it shows, in seconds of the film
  kind: LineKind;
  text: string;
}

export interface Session {
  title: string;
  lines: Line[];
  startedAgo: number; // in seconds, for the time it says it worked
  asksAt: number | null; // when it stops on a question
  question: string;
}

const FILES = [
  'src/sync/queue.ts',
  'src/charts/Mood.vue',
  'app/api/export.ts',
  'src/auth/lock.ts',
  'lib/prices.ts',
  'src/mail/receipts.ts',
  'db/migrations/041.sql',
  'src/scan/camera.ts',
  'tests/checkout.test.ts',
  'src/journal/store.ts',
];
const SAYINGS = [
  'I found where it comes from.',
  'The test fails before the fix, good.',
  'Two callers use the old name.',
  'Let me check the other platform.',
  'The cache is never cleared.',
  'This also happens on the web.',
  'Now the same change for Android.',
  'I will write the test first.',
];
// Each command with what it prints when all goes well, and when it does not.
const COMMANDS: [command: string, good: string, bad: string][] = [
  ['bun test', '214 pass, 0 fail', '1 fail: expected 3, got 2'],
  ['bun run typecheck', 'No errors', "Property 'id' is missing"],
  ['git diff --stat', '3 files changed', '27 files changed'],
  ['gh pr checks', 'All checks passed', '1 check failed'],
  ['rg "retry" src', '12 matches in 5 files', 'No matches'],
  ['bun run build', 'Built in 2.1s', 'TypeError: undefined is not a function'],
];
const ADDED = ['if (!entry) return null;', 'await queue.flush();', 'const next = clamp(value);', 'retries: 3,'];
const REMOVED = ['return entry.value;', 'queue.flush();', 'const next = value;', 'retries: 0,'];
const QUESTIONS = [
  'Do you want to run this command?',
  'Which one should I keep?',
  'Can I push this branch?',
  'Should I drop the old column?',
  'Do you want to make this edit?',
  'Can I restart the server?',
];
const BEFORE = 14; // lines already there as the film starts

export function sessionOf(ticket: OpeningTicket, index: number): Session {
  const random = randomOf(index * 7919 + 17);
  const pick = (from: string[]) => from[Math.floor(random() * from.length)] ?? '';
  const pace = 0.12 + random() * 0.3;
  const lines: Line[] = [{ at: -100, kind: 'asked', text: ticket.title }];
  let at = -BEFORE * pace;
  while (at < 11) {
    for (const [kind, text] of step(random, pick)) {
      lines.push({ at, kind, text });
      at += pace * (0.5 + random());
    }
  }
  const asks = random() < 0.55;
  return {
    title: ticket.title,
    lines,
    startedAgo: 20 + Math.floor(random() * 900),
    asksAt: asks ? 3.4 + random() * 2.6 : null,
    question: pick(QUESTIONS),
  };
}

function step(random: () => number, pick: (from: string[]) => string): [LineKind, string][] {
  const kind = random();
  const file = pick(FILES);
  if (kind < 0.22) return [['said', pick(SAYINGS)]];
  if (kind < 0.42)
    return [
      ['call', `Read(${file})`],
      ['result', `Read ${20 + Math.floor(random() * 300)} lines`],
    ];
  if (kind < 0.72)
    return [
      ['call', `Edit(${file})`],
      ['removed', pick(REMOVED)],
      ['added', pick(ADDED)],
      ['added', pick(ADDED)],
    ];
  const [command, good, bad] = COMMANDS[Math.floor(random() * COMMANDS.length)] ?? ['', '', ''];
  return [['call', `Bash(${command})`], random() < 0.35 ? ['error', bad] : ['result', good]];
}
