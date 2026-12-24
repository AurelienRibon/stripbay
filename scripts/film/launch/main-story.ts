import { NEW_PR } from '../../demo/prs';
import type { Move } from '../cast';
import type { Entry, Story } from '../stage';

// What the main film tells, from the words said out loud to the merge: STORM, the mood journal app of the demo, loses
// an entry deleted by mistake. Its agent builds a trash, asks the owner how long it keeps things, and hands it over.
// Each title holds one fact, short enough to be read at the pace of the film.

const PR_URL = 'https://github.com/storm-app/storm/pull/221';

export const SAID = "um so when I delete an entry it's just gone, there should be a way to get it back";

export const TITLE = 'Let people restore a deleted entry';

export const STORY: Story = {
  app: 'storm',
  closedBefore: [
    { id: 'STORM-1', status: 'dropped' }, // in the backlog
    { id: 'STORM-5', status: 'dropped' }, // scheduled
    { id: 'STORM-8', status: 'done' }, // scheduled
    { id: 'STORM-9', status: 'dropped' }, // its agent stopped on an error: another story
    { id: 'STORM-6', status: 'done' }, // in Todo, as the next one: the list ends on Closed in the window
    { id: 'STORM-14', status: 'done' },
  ],
  mergedOnGitHub: null,
  pinsCleared: true, // the list has the room
  typed: SAID,
  // As the prompt of the rewrite asks (src/llm/rewriter.ts): the outcome in the title, what was said in the body.
  rewrite: {
    title: TITLE,
    body: 'An entry deleted by mistake is gone for good. There should be a way to get it back.',
    type: 'feature',
    priority: 'high',
    slug: 'restore-deleted-entry',
    tags: [],
  },
  sessionName: 'storm-restore-entries',
  delivery: {
    prUrl: PR_URL,
    // Its CI still runs as the owner approves it: Stripbay merges it once it passes.
    pr: {
      ...NEW_PR,
      title: 'Keep deleted entries 30 days in a trash',
      checks: 'pending',
      headBranch: 'storm-15-restore-deleted-entry',
    },
    summary: {
      title: 'Deleted entries can be restored for 30 days',
      body: `Checked on an iPhone 15: [PR #221](${PR_URL})`,
    },
  },
};

export const FOUND: Entry = { kind: 'problem', title: 'Deleting an entry erases it at once' };
export const BUILT: Entry = { kind: 'progress', title: 'Deleted entries now go to a trash' };
export const QUESTION = 'How long should the trash keep an entry?';
export const ANSWER = '30 days, then erase it';
export const CHECKED: Entry = { kind: 'progress', title: 'The trash empties after 30 days' };

// What other agents of STORM do meanwhile.
export const FACE_ID_HANDED_OVER: Move = { id: 'STORM-13', to: 'review', by: 'agent' };
export const SYNC_HANDED_OVER: Move = { id: 'STORM-12', to: 'review', by: 'agent' };

// The ticket of the demo whose agent asks to run a command auto mode refused, and what it writes once it ran.
export const WAITS_FOR_YES = { id: 'STORM-7' };
export const SENT_TO_QA: Entry = { kind: 'progress', title: 'The preview build is with QA' };
