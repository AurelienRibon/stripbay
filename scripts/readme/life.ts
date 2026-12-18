import { NEW_PR } from '../demo/prs';
import type { Story } from '../film/stage';

// What the film of the life of a ticket tells: a bug of Deckbook, the card collection app of the demo, from the words
// typed in its bar to its merge. The owner closed the other open tickets before: one waits in review, and the new
// ticket has the room to move. Its agent hands it over while CI still runs on its pull request: approved, it waits in
// Merging until CI passes.

// Typed in a hurry, on one line of the bar.
export const TYPED = 'foil cards show the price of the normal card not the foil one';

const PR_URL = 'https://github.com/deckbook/app/pull/94';

export const LIFE: Story = {
  app: 'deckbook',
  closedBefore: [
    { id: 'DECK-1', status: 'dropped' },
    { id: 'DECK-2', status: 'done' },
    { id: 'DECK-4', status: 'dropped' },
  ],
  mergedOnGitHub: null,
  typed: TYPED,
  // Its title is short enough for its row in review, beside its pull request and Approve.
  rewrite: {
    title: 'Show the foil price on foil cards',
    body: '',
    type: 'bug',
    priority: 'normal',
    slug: 'foil-card-prices',
    tags: ['prices'],
  },
  sessionName: 'deck-foil-prices',
  delivery: {
    prUrl: PR_URL,
    pr: {
      ...NEW_PR,
      title: 'Price foil cards apart from non-foil ones',
      checks: 'pending',
      headBranch: 'deck-5-foil-card-prices',
    },
    summary: {
      title: 'Foil cards get a price of their own',
      body: `Priced per finish: [PR #94](${PR_URL})`,
      screenshot: null,
    },
  },
};
