import { join } from 'node:path';
import type { PrSnapshot } from '../../src/core/prs';

// The pull requests of the demo tickets, as GitHub would describe them. The seed writes them to
// $DOCKET_HOME/demo-prs.json, which scripts/demo/gh.ts serves in place of the GitHub CLI.

const READY: PrSnapshot = {
  title: '',
  state: 'open',
  checks: 'passing',
  review: 'none',
  mergeable: 'mergeable',
  head: '4f2a9c1',
};

export const DEMO_PRS: Record<string, PrSnapshot> = {
  'https://github.com/stoic-app/stoic/pull/214': { ...READY, title: 'Keep the mood chart points between tabs' },
  'https://github.com/stoic-app/stoic/pull/209': { ...READY, title: 'Expo SDK 54', state: 'merged' },
  'https://github.com/airbuilding/app/pull/1187': {
    ...READY,
    title: 'Energy dashboard: consumption and cost per building',
    review: 'approved',
  },
  'https://github.com/airbuilding/app/pull/1191': { ...READY, title: 'Energy dashboard: anomaly detection' },
  'https://github.com/airbuilding/app/pull/1175': {
    ...READY,
    title: 'Store lease dates as plain dates',
    mergeable: 'conflicting',
  },
  'https://github.com/artizap/api/pull/88': { ...READY, title: 'Laravel 12', checks: 'pending' },
  'https://github.com/artizap/web/pull/92': {
    ...READY,
    title: 'Keep the shipping quote when the address changes',
    state: 'draft',
    checks: 'failing',
  },
};

export function demoPrsFile(home: string): string {
  return join(home, 'demo-prs.json');
}
