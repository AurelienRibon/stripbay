import { pageData } from '../composables/resource';
import { fetchActivity } from '../lib/api';

// The page of an app takes a column on the right of its list from this width of the window: its pins, what it
// closed, its activity. Narrower, the pins stay above the list and the rest is not shown.
export const RAIL_QUERY = '(min-width: 1692px)';

const ACTIVITY_LOADED = 100; // the latest entries of the app, the owner's and Docket's lines among them

// What the agents of each app journaled lately, by its key.
export const appActivity = pageData((app: string) => fetchActivity(ACTIVITY_LOADED, app));
