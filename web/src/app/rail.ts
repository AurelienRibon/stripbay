import { pageData } from '../composables/resource';
import { fetchOwnerMoves } from '../lib/api';

// The page of an app takes a column on the right of its list from this width of the window: its pins, and what the
// owner last did on its tickets. Narrower, the list keeps the whole page, its pins above it.
export const RAIL_QUERY = '(min-width: 1692px)';

// What the owner last did on the tickets of each app, by its key.
export const appMoves = pageData((app: string) => fetchOwnerMoves(app));
