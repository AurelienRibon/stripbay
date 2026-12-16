import type { PrSnapshot } from '../../src/core/prs';
import type { TicketRewrite } from '../../src/core/rewrite';
import type { CallExplanation, EventKind } from '../../src/core/types';
import { NEW_PR } from '../demo/prs';

// What the film tells, from the words typed in the bar to the summary: a bug of Brickwise, the property management
// web app of the demo. Each title holds its fact, short enough to be read at the pace of the film.

export const APP = 'brickwise';

// Typed in the bar, short enough for its row in the list.
export const TYPED = 'Lease PDFs over 10 MB fail to upload';

// What the language model of a real Stripbay makes of it: the demo has none.
export const REWRITE: TicketRewrite = {
  title: TYPED,
  body: '',
  type: 'bug',
  priority: 'high',
  slug: 'lease-upload-limit',
  tags: [],
};

// What Claude Code titles the session after its first prompt.
export const SESSION_NAME = 'brick-lease-upload-limit';

export interface Entry {
  kind: Extract<EventKind, 'progress' | 'problem' | 'solution'>;
  title: string;
}

// What the agent finds before it needs the owner.
export const FINDINGS: Entry[] = [
  { kind: 'progress', title: 'Reproduced: a 12 MB lease gets a 413 before it reaches the API' },
  { kind: 'problem', title: 'nginx refuses any upload over 10 MB' },
  { kind: 'solution', title: 'The lease upload accepts 50 MB, every other route keeps 10 MB' },
];

// A command auto mode refuses the agent, and what a language model tells the owner of it.
export const REQUEST = {
  command:
    'ssh deploy@staging.brickwise.app "sudo sed -i \'s/10m/50m/\' /etc/nginx/conf.d/uploads.conf && sudo nginx -s reload"',
  reason: '[Shared Infrastructure]',
  explanation: {
    summary: 'Raises the upload limit of the staging server to 50 MB',
    purpose: 'Try the fix on staging with a real 38 MB lease.',
    risk: 'Changes staging by hand, production is not touched.',
    steps: [
      { code: "sudo sed -i 's/10m/50m/' /etc/nginx/conf.d/uploads.conf", does: 'Sets the upload limit to 50 MB' },
      { code: 'sudo nginx -s reload', does: 'Reloads nginx, no downtime' },
    ],
  } satisfies CallExplanation,
};

// Once allowed.
export const CHECKED: Entry = { kind: 'progress', title: 'On staging, a 38 MB lease uploads in 4 s' };

export const PR_URL = 'https://github.com/brickwise/app/pull/1203';

export const PR: PrSnapshot = {
  ...NEW_PR,
  title: 'Accept lease uploads up to 50 MB',
  headBranch: 'brick-6-lease-upload-limit',
};

const PR_LABEL = 'PR #1203';

export const SUMMARY = {
  title: 'Tenants can upload leases up to 50 MB',
  body: `Checked on staging with a 38 MB lease: [${PR_LABEL}](${PR_URL})`,
  prLabel: PR_LABEL,
  screenshot: 'lease-uploaded.png',
};
