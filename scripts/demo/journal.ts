import { homePath, recordJournal, type JournalNote } from '../../src/core/docket-journal';
import type { Store } from '../../src/core/db';
import { projectDir } from './tickets';

// Docket's own journal over the last day and a half: what the server did in the background, and what went wrong.

interface DemoNote extends JournalNote {
  minutesAgo: number;
  repeats?: number; // the same problem again, a minute apart each time
}

const stoic = homePath(projectDir('stoic'));
const loto = homePath(projectDir('loto'));

const NOTES: DemoNote[] = [
  {
    minutesAgo: 1700,
    source: 'server',
    kind: 'action',
    title: 'Server started on port 7878',
  },
  {
    minutesAgo: 1640,
    source: 'agents',
    kind: 'action',
    title: 'Agent launched on AIR-5',
    detail: 'Sonnet 5.5, medium effort',
    ticketId: 'AIR-5',
  },
  {
    minutesAgo: 1590,
    source: 'notify',
    kind: 'action',
    title: 'Notified: AIR-2 is ready for review',
    detail: 'Energy dashboard per building',
    ticketId: 'AIR-2',
  },
  {
    minutesAgo: 1500,
    source: 'backup',
    kind: 'action',
    title: 'Backed up the database',
    detail: '~/.docket/backups/docket-2026-11-15.db',
  },
  {
    minutesAgo: 420,
    source: 'update',
    kind: 'problem',
    title: 'Update to 1004a21 failed: the UI does not build: error TS2339',
    detail:
      "the UI does not build: error TS2339\n\n$ vite build\nsrc/ticket/ConversationPanel.vue:88:14 - error TS2339: Property 'day' does not exist on type 'Step'.\n\nThe previous version keeps running.",
  },
  {
    minutesAgo: 395,
    source: 'cleanup',
    kind: 'problem',
    title: 'Session 9b2e41c0 not removed, left alone until the server restarts',
    detail: 'Error: session 9b2e41c0 has a terminal attached',
  },
  {
    minutesAgo: 330,
    source: 'update',
    kind: 'problem',
    title: 'Update blocked: the main checkout is on branch fix/sidebar, not on main',
  },
  {
    minutesAgo: 300,
    source: 'notify',
    kind: 'action',
    title: 'Notified: STOIC-4 needs your answer',
    detail: 'Faut-il inclure les photos dans l’export PDF ?',
    ticketId: 'STOIC-4',
  },
  {
    minutesAgo: 262,
    source: 'agents',
    kind: 'action',
    title: 'Agent stopped on LOTO-4',
    ticketId: 'LOTO-4',
  },
  {
    minutesAgo: 240,
    source: 'agents',
    kind: 'action',
    title: 'Agent resumed on STOIC-6',
    ticketId: 'STOIC-6',
  },
  {
    minutesAgo: 140,
    repeats: 2,
    source: 'prs',
    kind: 'problem',
    title: 'PR #92 not read: HTTP 502: Bad Gateway (https://api.github.com/graphql)',
    detail: 'HTTP 502: Bad Gateway (https://api.github.com/graphql)',
    ticketId: 'ART-3',
  },
  {
    minutesAgo: 112,
    source: 'agents',
    kind: 'problem',
    title: 'Agent not launched on DOCK-3',
    detail:
      "git made no worktree for the agent: fatal: a branch named 'dock-3-list-columns' already exists\n\nPreparing worktree (new branch 'dock-3-list-columns')\nfatal: a branch named 'dock-3-list-columns' already exists",
    ticketId: 'DOCK-3',
  },
  {
    minutesAgo: 96,
    source: 'cleanup',
    kind: 'action',
    title: 'Removed the finished session 57e32161-4b1d-4a7e-9f0c-2d1e8a6b3c90',
    ticketId: 'STOIC-2',
  },
  {
    minutesAgo: 40,
    repeats: 3,
    source: 'checkouts',
    kind: 'problem',
    title: `${stoic} not pulled: the main checkout has uncommitted changes`,
  },
  {
    minutesAgo: 52,
    source: 'tidy',
    kind: 'action',
    title: `Tidied up after PR #9: removed the worktree ${stoic}/.claude/worktrees/stoic-2-expo-54, the branch stoic-2-expo-54`,
    detail: 'https://github.com/aurelienribon/stoic/pull/9',
    ticketId: 'STOIC-2',
  },
  {
    minutesAgo: 34,
    source: 'agents',
    kind: 'action',
    title: 'Agent launched on STOIC-7',
    detail: 'Fable 5.2, high effort',
    ticketId: 'STOIC-7',
  },
  {
    minutesAgo: 22,
    source: 'rewrite',
    kind: 'action',
    title: 'Rewrote LOTO-3 with a model',
    ticketId: 'LOTO-3',
  },
  {
    minutesAgo: 9,
    source: 'prs',
    kind: 'action',
    title: 'PR #12 merged',
    detail: 'https://github.com/aurelienribon/loto/pull/12',
    ticketId: 'LOTO-1',
  },
  {
    minutesAgo: 9,
    source: 'checkouts',
    kind: 'action',
    title: `Pulled ${loto} to 0c4d2e1`,
    detail: '0c4d2e1 Replace Moment.js with date-fns (#12)',
  },
  {
    minutesAgo: 8,
    source: 'update',
    kind: 'action',
    title: 'New version on main: d2f1a0c',
    detail: 'd2f1a0c Launch the agent from main as last fetched when a fetch fails at that moment (#85)',
  },
  {
    minutesAgo: 8,
    source: 'update',
    kind: 'action',
    title: 'Built the UI',
    detail: 'vite v7.1.3 building for production...\n✓ 1204 modules transformed.\n✓ built in 4.21s',
  },
  {
    minutesAgo: 7,
    source: 'update',
    kind: 'action',
    title: 'Restarting on d2f1a0c',
    detail: 'The new server code starts, and the database is ready for it.',
  },
  {
    minutesAgo: 7,
    source: 'server',
    kind: 'action',
    title: 'Server started on port 7878',
  },
];

export function seedJournal(store: Store, now: number = Date.now()): void {
  for (const { minutesAgo, repeats = 1, ...note } of NOTES) {
    for (let time = 0; time < repeats; time++) {
      recordJournal(store, note, new Date(now - (minutesAgo - time) * 60_000).toISOString());
    }
  }
}
