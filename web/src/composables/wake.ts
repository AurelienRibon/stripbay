import type { TicketSession } from '../../../src/core/types';
import { resumeAgent } from '../lib/api';
import { requestRefresh } from './live';
import { attempt, showTicketToast } from './toast';

// Restarts the session in the background, to read what the owner just wrote on its ticket: its claim tells it.
// A toast says it is back, or why not.
export async function wakeAgent(session: Pick<TicketSession, 'ticketId' | 'sessionId'>): Promise<void> {
  const resumed = await attempt(() => resumeAgent(session.ticketId, session.sessionId));
  requestRefresh();
  if (resumed) showTicketToast(session.ticketId, 'agent resumed');
}
