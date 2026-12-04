import { h } from 'vue';
import TicketTip from '../components/TicketTip.vue';
import type { TooltipContent } from './tooltip';

// The tooltip of a ticket id, for `v-tooltip`: where the ticket stands, then its title, read as it shows.
export function ticketTipOf(id: string): TooltipContent {
  return () => [h(TicketTip, { id })];
}
