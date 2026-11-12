import type { Store } from '../core/db';
import { handoversAfter, lastEventId, type Handover } from '../core/handovers';
import type { ChangeHub } from './changes';

// Shows a notification of the system: what happened, then a line of detail (may be empty).
export type Notifier = (headline: string, detail: string) => void;

// Notifies the owner when an agent asks a question or hands a ticket over for review, so the Docket tab
// does not have to be watched. Returns how to stop.
export function notifyHandovers(store: Store, changes: ChangeHub, notify: Notifier): () => void {
  let seen = lastEventId(store);
  return changes.subscribe(() => {
    const handovers = handoversAfter(store, seen);
    seen = handovers.at(-1)?.eventId ?? seen;
    for (const handover of handovers) notify(headline(handover), handover.private ? '' : handover.title);
  });
}

// The notification center of macOS. Null elsewhere, and with DOCKET_NOTIFY=off (a demo server).
export function systemNotifier(): Notifier | null {
  if (process.platform !== 'darwin' || process.env.DOCKET_NOTIFY === 'off') return null;
  return (headline, detail) => {
    Bun.spawn([OSASCRIPT, ...SCRIPT.flatMap((line) => ['-e', line]), headline, detail], {
      stdin: 'ignore',
      stdout: 'ignore',
      stderr: 'ignore',
    });
  };
}

const OSASCRIPT = '/usr/bin/osascript';
// The texts travel as arguments, never inside the script.
const SCRIPT = [
  'on run argv',
  'display notification (item 2 of argv) with title "Docket" subtitle (item 1 of argv)',
  'end run',
];

// A private app's ticket is named by its id only: a notification shows on a shared screen too.
function headline(handover: Handover): string {
  const what = handover.kind === 'question' ? 'needs your answer' : 'is ready for review';
  return `${handover.ticketId} ${what}`;
}
