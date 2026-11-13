import type { TicketStatus } from './types';

// Rules about launching an agent that need no database: shared by the server and the web UI.

// A ticket still to do, or one whose agent is gone.
const LAUNCHABLE: TicketStatus[] = ['backlog', 'todo', 'doing'];

export function isLaunchable(status: TicketStatus): boolean {
  return LAUNCHABLE.includes(status);
}
