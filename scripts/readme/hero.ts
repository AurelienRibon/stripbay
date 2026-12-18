import { NEW_PR } from '../demo/prs';
import type { Move } from '../film/cast';
import type { Story } from '../film/stage';

// What the first film of the site tells: STORM, the mood journal app of the demo, busy. Its tickets move by
// themselves, as their agents hand work over or ask a question and as the owner approves, answers or sends work back.
// In the middle, a bug is typed in the bar and goes all the way to Closed. Every other ticket that moves comes back
// where it was, and the film opens on the typed bug as it ends, just closed: it loops.
//
// Before the film, the owner unpinned what the app kept on its page and closed what was scheduled or in the backlog:
// the tickets have the room, and the frame holds every group down to Closed.

// Typed in a hurry, on one line of the bar.
export const TYPED = 'the streak resets when you write after midnight';

const PR_URL = 'https://github.com/storm-app/storm/pull/219';

export const HERO: Story = {
  app: 'storm',
  closedBefore: [
    { id: 'STORM-1', status: 'dropped' }, // in the backlog
    { id: 'STORM-5', status: 'dropped' }, // scheduled
    { id: 'STORM-8', status: 'done' }, // scheduled
  ],
  mergedOnGitHub: null,
  pinsCleared: true,
  typed: TYPED,
  rewrite: {
    title: 'Keep the streak for entries written after midnight',
    body: 'An entry written after midnight resets the streak: it should count for the day before.',
    type: 'bug',
    priority: 'normal',
    slug: 'streak-after-midnight',
    tags: ['profile'],
  },
  sessionName: 'storm-streak-after-midnight',
  delivery: {
    prUrl: PR_URL,
    pr: { ...NEW_PR, title: 'Count entries written before 4 AM for the day before', headBranch: 'storm-15-streak' },
    summary: {
      title: 'Entries written before 4 AM count for the day before',
      body: `The streak holds for a night owl: [PR #219](${PR_URL})`,
      screenshot: null,
    },
  },
};

// Face ID lock: its agent hands it over, the owner sends it back.
export const FACE_ID_HANDED_OVER: Move = { id: 'STORM-13', to: 'review', by: 'agent' };
export const FACE_ID_SENT_BACK: Move = { id: 'STORM-13', to: 'doing', by: 'owner' };

// The mood chart: approved, reopened as the flicker comes back on iPad, handed over again.
export const CHART_APPROVED: Move = { id: 'STORM-3', to: 'done', by: 'owner' };
export const CHART_REOPENED: Move = { id: 'STORM-3', to: 'doing', by: 'owner' };
export const CHART_HANDED_OVER: Move = { id: 'STORM-3', to: 'review', by: 'agent' };

// The PDF export: the owner answers its question, its agent asks another one.
export const EXPORT_ANSWERED: Move = { id: 'STORM-4', to: 'doing', by: 'owner' };
export const EXPORT_ASKS: Move = { id: 'STORM-4', to: 'blocked', by: 'agent' };

// iCloud sync: its agent asks a question, the owner answers it.
export const SYNC_ASKS: Move = { id: 'STORM-12', to: 'blocked', by: 'agent' };
export const SYNC_ANSWERED: Move = { id: 'STORM-12', to: 'doing', by: 'owner' };
