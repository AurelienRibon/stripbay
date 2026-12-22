import type { AgentSetup, Priority, TicketStatus, TicketType } from '../../../src/core/types';

// The tickets the film `focus` adds to STORM, the mood journal app of the demo, for its list to be as full as the one
// of someone who hands everything to agents: code or not, at work, handed over, merging, to do. Those the film moves
// have a name.

export interface FocusTicket {
  title: string;
  type: TicketType;
  priority: Priority;
  tags?: string[];
  body?: string;
  status: Extract<TicketStatus, 'backlog' | 'todo' | 'doing' | 'done'>; // before the film. done: approved, its pull request merging
  agent?: AgentSetup; // of the agent on it, or of the one that takes it in the film
  pr?: number; // its pull request
  minutesAgo: number; // its last change
  steps?: string[]; // what its agent logged before the film
  owner?: OwnerWords; // what the owner last wrote on it, at its last change
}

// The owner's words on a ticket at work: his answer to a question, what he sent it back with, or a comment.
interface OwnerWords {
  on: 'blocked' | 'review' | 'doing'; // the status the ticket had then
  words: string;
}

const OPUS: AgentSetup = { model: 'claude-opus-5-6', effort: 'high' };
const SONNET: AgentSetup = { model: 'claude-sonnet-5-6', effort: 'medium' };

// The one that asks. Its question is of the kind only the owner answers, in three words.
export const TRIAL: FocusTicket = {
  title: 'Warn people before their free trial ends',
  type: 'feature',
  priority: 'normal', // a few rows down in Doing: the eye follows it up to Blocked
  tags: ['ios', 'android'],
  body: 'Some people forget the trial and are surprised by the first payment. Send them a notification before it ends, with the price and a link to cancel.',
  status: 'doing',
  agent: OPUS,
  minutesAgo: 9,
  steps: ['The notification opens the page of the subscription', 'Checked on an iPhone 15 and a Pixel 8'],
};
export const QUESTION = {
  title: 'How many days before the end of the trial?',
  body: 'The notification is ready, and tested on both phones. I only need the day to send it.',
};
export const ANSWER = 'Two days before.';

export const PHOTOS: FocusTicket = {
  title: 'Photos from Android show up sideways',
  type: 'bug',
  priority: 'high',
  tags: ['android'],
  status: 'doing',
  agent: OPUS,
  minutesAgo: 12,
};

export const RELEASE_NOTES: FocusTicket = {
  title: 'Write the release notes of version 2.5',
  type: 'chore',
  priority: 'normal',
  status: 'doing',
  agent: SONNET,
  minutesAgo: 7,
};

export const ACCENTS: FocusTicket = {
  title: 'Search finds nothing when a word has an accent',
  type: 'bug',
  priority: 'high',
  tags: ['ios', 'android'],
  status: 'doing',
  agent: OPUS,
  minutesAgo: 16,
  owner: { on: 'review', words: 'Check the words with an apostrophe too.' },
};

export const APP_STORE_REVIEWS: FocusTicket = {
  title: 'Sort the 48 App Store reviews of this month by topic',
  type: 'chore',
  priority: 'normal',
  tags: ['research'],
  status: 'doing',
  agent: SONNET,
  minutesAgo: 5,
};

export const EMOJI: FocusTicket = {
  title: 'Accept emoji in the name of a tag',
  type: 'bug',
  priority: 'normal',
  tags: ['ios'],
  status: 'done',
  agent: SONNET,
  pr: 216,
  minutesAgo: 11,
};

export const DELETE_ENTRY: FocusTicket = {
  title: 'Ask before deleting an entry',
  type: 'feature',
  priority: 'high',
  status: 'todo',
  agent: OPUS,
  minutesAgo: 34,
};

export const SHARE_LOGO: FocusTicket = {
  title: 'The share sheet still shows the old logo',
  type: 'bug',
  priority: 'high',
  tags: ['ios'],
  status: 'todo',
  agent: SONNET,
  minutesAgo: 48,
};

export const WEEKLY_EMAIL: FocusTicket = {
  title: 'Write the email for people who stopped writing',
  type: 'chore',
  priority: 'high',
  tags: ['support'],
  status: 'todo',
  agent: OPUS,
  minutesAgo: 75,
};

const OTHERS: FocusTicket[] = [
  {
    title: 'Import a journal from Day One',
    type: 'feature',
    priority: 'normal',
    tags: ['export'],
    status: 'doing',
    agent: OPUS,
    minutesAgo: 21,
    owner: { on: 'blocked', words: 'Yes, keep the photos too.' },
  },
  {
    title: 'Translate the App Store page into Spanish and German',
    type: 'chore',
    priority: 'normal',
    status: 'doing',
    agent: SONNET,
    minutesAgo: 3,
    owner: { on: 'doing', words: 'Keep it informal in both languages.' },
  },
  {
    title: 'Open the app in less than one second',
    type: 'feature',
    priority: 'normal',
    tags: ['android'],
    status: 'doing',
    agent: OPUS,
    minutesAgo: 26,
  },
  {
    title: 'Delete the photos of the entries that are gone',
    type: 'chore',
    priority: 'low',
    tags: ['sync'],
    status: 'doing',
    agent: SONNET,
    minutesAgo: 18,
  },
  {
    title: 'Mood colors that work for color-blind people',
    type: 'feature',
    priority: 'normal',
    tags: ['charts'],
    status: 'todo',
    minutesAgo: 80,
  },
  {
    title: 'Backups fail when the phone is almost full',
    type: 'bug',
    priority: 'normal',
    tags: ['sync'],
    status: 'todo',
    minutesAgo: 110,
  },
  {
    title: 'Thank the 12 people who tested version 2.4',
    type: 'chore',
    priority: 'normal',
    tags: ['support'],
    status: 'todo',
    minutesAgo: 145,
  },
  {
    title: 'Add a photo from the lock screen widget',
    type: 'feature',
    priority: 'normal',
    tags: ['ios', 'widget'],
    status: 'todo',
    minutesAgo: 175,
  },
  {
    title: 'Let people choose the first day of the week',
    type: 'feature',
    priority: 'normal',
    tags: ['charts'],
    status: 'todo',
    minutesAgo: 95,
  },
  {
    title: 'Record a voice note in an entry',
    type: 'feature',
    priority: 'normal',
    tags: ['ios', 'android'],
    status: 'todo',
    minutesAgo: 130,
  },
  {
    title: 'Find ten testers who use VoiceOver',
    type: 'chore',
    priority: 'normal',
    tags: ['research'],
    status: 'todo',
    minutesAgo: 160,
  },
  {
    title: 'The keyboard hides the last line of a long entry',
    type: 'bug',
    priority: 'normal',
    tags: ['android'],
    status: 'todo',
    minutesAgo: 190,
  },
  {
    title: 'Show the most used words of the month',
    type: 'feature',
    priority: 'normal',
    tags: ['charts'],
    status: 'todo',
    minutesAgo: 220,
  },
  {
    title: 'Move the help pages to the new site',
    type: 'chore',
    priority: 'normal',
    tags: ['support'],
    status: 'todo',
    minutesAgo: 260,
  },
  {
    title: 'Make the Android app smaller than 40 MB',
    type: 'chore',
    priority: 'low',
    tags: ['android'],
    status: 'todo',
    minutesAgo: 300,
  },
  {
    title: 'Use the whole screen of an iPad',
    type: 'feature',
    priority: 'low',
    tags: ['ios'],
    status: 'todo',
    minutesAgo: 420,
  },
  {
    title: 'Log a mood from the Apple Watch',
    type: 'idea',
    priority: 'normal',
    status: 'backlog',
    minutesAgo: 1500,
  },
  {
    title: 'A theme for each season',
    type: 'idea',
    priority: 'low',
    status: 'backlog',
    minutesAgo: 2900,
  },
];

// In the order they were written, which gives them their numbers. In Doing, the last written comes first in each
// priority: those the film moves are among the rows the camera shows.
export const FOCUS_TICKETS: FocusTicket[] = [
  ...OTHERS,
  WEEKLY_EMAIL,
  EMOJI,
  SHARE_LOGO,
  ACCENTS,
  PHOTOS,
  DELETE_ENTRY,
  APP_STORE_REVIEWS,
  TRIAL,
  RELEASE_NOTES,
];
