import type { Move } from '../film/cast';

// What the film of the sidebar tells: one window for all the apps, each row saying what waits in it. It opens on
// STORM, the busy app of the demo. In Luck, the lottery results site, an agent hands its work over: the owner opens
// Luck and approves it. Meanwhile in Craftly, the marketplace of handmade goods, an agent asks a question: the owner
// opens Craftly, where it waits under Blocked.

export const OPENS_ON = 'storm';
export const LUCK = 'luck';
export const CRAFTLY = 'craftly';

// The statistics page of Luck: its agent hands it over, the owner approves it from the list.
export const STATS = 'LUCK-5';
export const STATS_HANDED_OVER: Move = { id: STATS, to: 'review', by: 'agent' };

// The checkout bug of Craftly: its agent asks a question, and is back at work once the film is over, as the film of
// the rewrite finds it.
export const CHECKOUT = 'CRAFT-3';
export const CHECKOUT_ASKS: Move = { id: CHECKOUT, to: 'blocked', by: 'agent' };
export const CHECKOUT_BACK_AT_WORK: Move = { id: CHECKOUT, to: 'doing', by: 'agent' };
