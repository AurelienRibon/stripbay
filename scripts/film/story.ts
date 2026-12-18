import type { PrSnapshot } from '../../src/core/prs';
import type { TicketRewrite } from '../../src/core/rewrite';
import { NEW_PR } from '../demo/prs';
import type { DeniedCommand, Entry, Story } from './stage';

// What the film tells, from the words typed in the bar to the summary: a bug of Brickwise, the property management
// web app of the demo. Each title holds its fact, short enough to be read at the pace of the film.

export const APP = 'brickwise';

// Typed in a hurry, on one line of the bar.
export const TYPED = 'lease pdfs over 10mb fail to upload, tenants just get an error';

// What the language model of a real Stripbay makes of it, as its prompt asks (src/llm/rewriter.ts). Its title is
// short enough for its row in the list.
const REWRITE: TicketRewrite = {
  title: 'Accept lease PDFs over 10 MB',
  body: 'Tenants get an error when they upload one.',
  type: 'bug',
  priority: 'high',
  slug: 'lease-upload-limit',
  tags: [],
};

// What Claude Code titles the session after its first prompt.
const SESSION_NAME = 'brick-lease-upload-limit';

// What the agent finds before it needs the owner.
export const FINDINGS: Entry[] = [
  { kind: 'progress', title: 'Reproduced: a 12 MB lease gets a 413 before it reaches the API' },
  { kind: 'problem', title: 'nginx refuses any upload over 10 MB' },
  { kind: 'solution', title: 'The lease upload accepts 50 MB, every other route keeps 10 MB' },
];

// A command auto mode refuses the agent, and what a language model tells the owner of it.
export const REQUEST: DeniedCommand = {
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
  },
};

// Once allowed.
export const CHECKED: Entry = { kind: 'progress', title: 'On staging, a 38 MB lease uploads in 4 s' };

const PR_URL = 'https://github.com/brickwise/app/pull/1203';

const PR: PrSnapshot = {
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

// What the stage plays: the owner closed the other open tickets of Brickwise before the film, so that all it plays
// stays in its frame. The two tickets with an agent at work stay, and the new one joins them.
export const FILM: Story = {
  app: APP,
  closedBefore: [
    { id: 'BRICK-2', status: 'done' }, // approved: Stripbay merges its pull requests
    { id: 'BRICK-3', status: 'dropped' },
    { id: 'BRICK-4', status: 'done' },
    { id: 'BRICK-5', status: 'done' },
  ],
  mergedOnGitHub: { ticketId: 'BRICK-1', url: 'https://github.com/brickwise/app/pull/1175' }, // conflict fixed
  typed: TYPED,
  rewrite: REWRITE,
  sessionName: SESSION_NAME,
  delivery: { prUrl: PR_URL, pr: PR, summary: SUMMARY },
};
