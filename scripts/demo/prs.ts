import { join } from 'node:path';
import type { PrSnapshot } from '../../src/core/prs';

// The pull requests of the demo tickets, as GitHub would describe them. The seed writes them to
// $STRIPBAY_HOME/demo-prs.json, which scripts/demo/gh.ts serves in place of the GitHub CLI.

// A pull request just opened, with nothing against it.
export const NEW_PR: PrSnapshot = {
  title: '',
  state: 'open',
  checks: 'passing',
  review: 'none',
  mergeable: 'mergeable',
  head: '4f2a9c1',
  headBranch: 'demo',
  mergeCommit: null,
  failedChecks: [],
  feedback: [],
  threads: [],
};

export const DEMO_PRS: Record<string, PrSnapshot> = {
  'https://github.com/storm-app/storm/pull/214': { ...NEW_PR, title: 'Keep the mood chart points between tabs' },
  'https://github.com/storm-app/storm/pull/209': { ...NEW_PR, title: 'Expo SDK 54', state: 'merged' },
  'https://github.com/storm-app/storm/pull/216': {
    ...NEW_PR,
    title: 'Search the journal by word, mood and tag',
    review: 'approved',
  },
  'https://github.com/storm-app/storm/pull/217': {
    ...NEW_PR,
    title: 'Give the mood colors a dark value',
    checks: 'pending',
  },
  'https://github.com/storm-app/storm/pull/218': {
    ...NEW_PR,
    title: 'Lock the journal behind Face ID',
    state: 'draft',
  },
  'https://github.com/brickwise/app/pull/1187': {
    ...NEW_PR,
    title: 'Energy dashboard: consumption and cost per building',
    review: 'approved',
  },
  'https://github.com/brickwise/app/pull/1191': { ...NEW_PR, title: 'Energy dashboard: anomaly detection' },
  'https://github.com/brickwise/app/pull/1175': {
    ...NEW_PR,
    title: 'Store lease dates as plain dates',
    mergeable: 'conflicting',
  },
  'https://github.com/deckbook/app/pull/88': { ...NEW_PR, title: 'Collection export to CSV and JSON' },
  'https://github.com/craftly/api/pull/88': { ...NEW_PR, title: 'Laravel 12', checks: 'pending' },
  'https://github.com/craftly/web/pull/92': {
    ...NEW_PR,
    title: 'Keep the shipping quote when the address changes',
    state: 'draft',
    checks: 'failing',
    failedChecks: [{ name: 'e2e / checkout', url: 'https://github.com/craftly/web/actions/runs/7731/job/21544' }],
    feedback: [
      {
        id: 'review-1',
        url: 'https://github.com/craftly/web/pull/92#pullrequestreview-1',
        author: 'copilot-pull-request-reviewer',
        verdict: 'commented',
        body: 'The quote is kept, but it is not refreshed when the new address changes the shipping zone.',
      },
    ],
    threads: [
      {
        id: 'thread-1',
        path: 'src/checkout/quote.ts',
        line: 42,
        resolved: false,
        comments: [
          {
            author: 'copilot-pull-request-reviewer',
            bot: true,
            body: '`keepQuote` ignores the zone of the new address.',
            reviewId: 'review-1',
          },
        ],
      },
    ],
  },
  'https://github.com/aurelienribon/stripbay/pull/90': {
    ...NEW_PR,
    title: 'Let Stripbay open, follow and tidy up the pull requests of a ticket',
    state: 'merged',
  },
  'https://github.com/aurelienribon/stripbay/pull/104': {
    ...NEW_PR,
    title: 'Make the toast island swell like a bubble, evenly around its text',
    state: 'merged',
  },
  'https://github.com/aurelienribon/stripbay/pull/279': {
    ...NEW_PR,
    title: "fix: start the CLA workflow on outside pull requests, skip the owner's",
    state: 'merged',
  },
  'https://github.com/aurelienribon/stripbay/pull/301': {
    ...NEW_PR,
    title: 'feat: open a ticket beside the list of its app on wide windows',
  },
};

export function demoPrsFile(home: string): string {
  return join(home, 'demo-prs.json');
}
