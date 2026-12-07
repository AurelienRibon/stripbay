import { TICKET_STATUSES, WAITING_STATUSES, type StatusChange, type TicketStatus, type WaitingStatus } from './types';

// How a status change is journaled, as the title of a system event: written by the server, read back by it and by
// the web UI.

const TITLE = /^Status: (\w+) → (\w+)(, approved)?$/;

// "Status: <from> → <to>", then ", approved" when the owner approved the work with it.
export function statusChangeTitle(from: TicketStatus, to: TicketStatus, approved: boolean): string {
  return `Status: ${from} → ${to}${approved ? ', approved' : ''}`;
}

// The change a title tells, null for any other title.
export function parseStatusChange(title: string): StatusChange | null {
  const match = TITLE.exec(title);
  const from = TICKET_STATUSES.find((status) => status === match?.[1]);
  const to = TICKET_STATUSES.find((status) => status === match?.[2]);
  return from && to ? { from, to, approved: match?.[3] !== undefined } : null;
}

// Whether a ticket in that status may be set aside as waiting on someone else (waiting.ts).
export function isWaitingStatus(status: TicketStatus): status is WaitingStatus {
  return WAITING_STATUSES.some((waiting) => waiting === status);
}
