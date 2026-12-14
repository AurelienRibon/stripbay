import { pageData } from '../composables/resource';
import { fetchTicket } from '../lib/api';

// The whole ticket of each id: its page, and its place beside the list of its app.
export const ticketData = pageData(fetchTicket);
