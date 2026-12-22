import { join } from 'node:path';
import { setCliAgent } from '../../../src/core/cli-agent';
import { USER } from '../../../src/core/context';
import { nowIso, openStore, type Store } from '../../../src/core/db';
import { startListening } from '../../../src/core/listeners';
import { lastSessionId } from '../../../src/core/sessions';
import { updateTicket } from '../../../src/core/tickets';
import type { Priority, TicketStatus, TicketType } from '../../../src/core/types';
import { NEW_PR } from '../../demo/prs';
import type { Story } from '../stage';

// The tickets of the film `agents`, in Deckbook, the card collection app of the demo. A big one waits in Todo. One has
// its agent at work, and one was handed over for review: its agent did what the big one needs too. The list is short,
// and each title fits beside the terminal.

export const APP = 'deckbook';
export const BINDER = 'DECK-1';
export const HOLO = 'DECK-4';
const EXPORT = 'DECK-3';

export interface NewTicket {
  id: string;
  title: string;
}

// What the agent in the terminal adds: the next two tickets of the app.
export const CROP: NewTicket = { id: 'DECK-5', title: 'Crop the nine cards' };
export const PRICE: NewTicket = { id: 'DECK-6', title: 'Price the nine cards' };

interface TicketLook {
  id: string;
  title: string;
  type: TicketType;
  priority: Priority;
  status: TicketStatus;
  minutesAgo: number; // its last change, a little less than its row says: it says the same all along the film
}

const TICKETS: TicketLook[] = [
  {
    id: BINDER,
    title: 'Scan a whole binder page',
    type: 'feature',
    priority: 'normal',
    status: 'todo',
    minutesAgo: 54.6,
  },
  {
    id: EXPORT,
    title: 'Export a collection to CSV',
    type: 'feature',
    priority: 'normal',
    status: 'doing',
    minutesAgo: 2.6,
  },
  {
    id: HOLO,
    title: 'Read holo cards in warm light',
    type: 'bug',
    priority: 'high',
    status: 'review',
    minutesAgo: 25.6,
  },
];

const PR_URL = 'https://github.com/deckbook/app/pull/95';

// What the stage plays (film/stage.ts): the agent launched on the first ticket hands it over, with a pull request
// ready to merge. The model has nothing better than the title the agent gave it.
export const STORY: Story = {
  app: APP,
  closedBefore: [{ id: 'DECK-2', status: 'done' }],
  mergedOnGitHub: null,
  typed: CROP.title,
  rewrite: { title: CROP.title, body: '', type: 'feature', priority: 'normal', slug: 'crop-nine-cards', tags: [] },
  sessionName: 'deck-crop-cards',
  delivery: {
    prUrl: PR_URL,
    pr: { ...NEW_PR, title: 'Crop the nine cards of a binder page', headBranch: 'deck-5-crop' },
    summary: {
      title: 'A photo of a binder page gives nine cropped cards',
      body: `Checked on 40 photos: [PR #95](${PR_URL})`,
    },
  },
};

// The tickets as the film finds them. Their sessions go on from the folder of the app, which a session is resumed from,
// and the agent started from the command line is the one of the other films: Opus at high effort.
export async function setTheTickets(home: string, url: string): Promise<void> {
  const store = openStore(home);
  setCliAgent(home, { model: 'opus', effort: 'high' });
  store.db
    .query('UPDATE sessions SET cwd = ? WHERE ticket_id IN (SELECT id FROM tickets WHERE app = ?)')
    .run(folderOf(home), APP);
  for (const { id, title, type, priority, status } of TICKETS) {
    updateTicket(store, id, { title, type, priority, status, tags: [] }, USER);
  }
  await resumeAgent(store, url, EXPORT);
  for (const { id, minutesAgo } of TICKETS) {
    const at = new Date(Date.now() - minutesAgo * 60_000).toISOString();
    store.db.query('UPDATE tickets SET updated_at = ? WHERE id = ?').run(at, id);
  }
}

// The agent launched on the ticket listens on it, as a real one does from its first minute. The one of the demo runs
// nothing: pid 1 signs for its claim, as for the others (seed-demo.ts).
export function listenOn(home: string, ticketId: string): void {
  const store = openStore(home);
  const session = lastSessionId(store, ticketId);
  if (!session) throw new Error(`No agent was launched on ${ticketId}`);
  startListening(store, [ticketId], session, 1, nowIso());
}

// The repository of the app in the demo (readme/demo.ts).
export function folderOf(home: string): string {
  return join(home, 'repositories', APP);
}

async function resumeAgent(store: Store, url: string, ticketId: string): Promise<void> {
  const session = lastSessionId(store, ticketId);
  const response = await fetch(`${url}/api/tickets/${ticketId}/sessions/${session}/resume`, { method: 'POST' });
  if (!response.ok) throw new Error(`Could not resume the agent of ${ticketId}: ${await response.text()}`);
}
