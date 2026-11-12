import { useRoute, useRouter } from 'vue-router';
import { visibleAppOfTicketId } from './privacy';

// Leaves the open ticket for the page the user came from, or for its app's list when the ticket was
// opened directly (a link, a reload in a new tab).
export function useLeaveTicket(): () => void {
  const route = useRoute();
  const router = useRouter();

  return () => {
    if (route.name !== 'ticket') return;
    if (window.history.state?.back) return router.back();
    const app = visibleAppOfTicketId(String(route.params.ticketId));
    void router.push(app ? `/a/${app.key}` : '/');
  };
}
