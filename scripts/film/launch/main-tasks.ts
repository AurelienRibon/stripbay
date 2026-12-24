import { USER } from '../../../src/core/context';
import { openStore } from '../../../src/core/db';
import { finishRewrite } from '../../../src/core/rewrite';
import { createTicket } from '../../../src/core/tickets';

// The first caption counts about 50 tasks, and the demo has half of them open: the owner noted these for later in the
// other apps, whose rows in the sidebar count them. No page of the film lists them.

const NOTED: Record<string, string[]> = {
  brickwise: [
    'Let tenants pick a slot for the boiler check',
    'Remind the owner a month before a lease ends',
    'Show the deposit on the page of a tenant',
    'Print the inventory of an apartment',
    'Sort the buildings by city',
    'Warn when a receipt has no email to go to',
  ],
  craftly: [
    'Let buyers follow a workshop',
    'Show how many pieces are left',
    'Send a photo of the parcel to the buyer',
    'Suggest a price from similar pieces',
    'Let an artisan close the shop for a week',
  ],
  deckbook: [
    'Sort the binder by rarity',
    'Mark the cards that are up for trade',
    'Show the value of a deck',
    'Keep a wish list',
    'Find the cards missing from a set',
  ],
  luck: ['Compare two grids', 'Share a grid with a link', 'Remember my last ten grids'],
  stripbay: ['Search inside the timelines', 'Copy a ticket to another app', 'Undo a drop'],
};

export function noteTasks(home: string): void {
  const store = openStore(home);
  for (const [app, titles] of Object.entries(NOTED)) {
    for (const title of titles) {
      const { id } = createTicket(store, { app, title, type: 'idea', status: 'backlog' }, USER);
      finishRewrite(store, id); // no model rewrites it while the film runs
    }
  }
}
