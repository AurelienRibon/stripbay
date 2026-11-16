import { reactive } from 'vue';

// The agents being launched, by ticket id, shared by every page: launched from the ticket's page, the agent
// starts while the list comes back, and the list's button must show it spinning too.
//
// `launched`: the server took it, the ticket moves to Doing and its list button goes away at the next refresh.
// It spins until then, and is forgotten when that button goes. One mounted later, on a ticket back to Todo,
// starts fresh.
type Launch = 'pending' | 'launched';

const launches = reactive(new Map<string, Launch>());

export function isLaunching(ticketId: string): boolean {
  return launches.has(ticketId);
}

export function startLaunch(ticketId: string): void {
  launches.set(ticketId, 'pending');
}

export function endLaunch(ticketId: string, launched: boolean): void {
  if (launched) launches.set(ticketId, 'launched');
  else launches.delete(ticketId);
}

// For the list's button, as it mounts and unmounts.
export function forgetLaunched(ticketId: string): void {
  if (launches.get(ticketId) === 'launched') launches.delete(ticketId);
}
