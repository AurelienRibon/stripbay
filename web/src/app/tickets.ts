import { pageData } from '../composables/resource';
import { fetchTickets } from '../lib/api';

// The tickets of each app, by its key: its list, and the tickets beside an open one in a wide window.
export const appTickets = pageData((app: string) => fetchTickets({ app }));
