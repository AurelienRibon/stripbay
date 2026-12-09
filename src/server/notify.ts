import type { Store } from '../core/db';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import { handoversAfter, lastEventId, type Handover } from '../core/handovers';
import type { StalledTicket } from '../core/stalled';
import { installDesktopApp } from '../desktop/app';
import type { ChangeHub } from './changes';

// What a notification of the system shows, and the UI route a click on it opens.
export interface Notice {
  ticketId: string;
  title: string; // the app's name
  subtitle: string; // what happened to which ticket
  body: string; // may be empty
  color: string; // the app's accent, behind the badge
  badge: string; // a letter on the color
  path: string;
}

export type Notifier = (notice: Notice) => void;

// Notifies the owner when an agent asks a question, makes a request, hands a ticket over for review or answers
// on one he approved, so the Stripbay tab does not have to be watched. Returns how to stop.
export function notifyHandovers(store: Store, changes: ChangeHub, notify: Notifier): () => void {
  let seen = lastEventId(store);
  return changes.subscribe(() => {
    const handovers = handoversAfter(store, seen);
    seen = handovers.at(-1)?.eventId ?? seen;
    for (const handover of handovers) notify(noticeOf(handover));
  });
}

// The notification center of macOS, through Stripbay.app once it is built, or the package this server runs from (a
// click opens the ticket in its window), through Script Editor before or without it (a click there opens Script
// Editor). Null elsewhere, and with STRIPBAY_NOTIFY=off (a demo server).
export function systemNotifier(store: Store, port: number): Notifier | null {
  if (process.platform !== 'darwin' || process.env.STRIPBAY_NOTIFY === 'off') return null;
  let app: string | null = null;
  installDesktopApp(store.home, port).then(
    (executable) => (app = executable),
    (error) => {
      const title = 'Stripbay.app not built: notifications go through Script Editor, stripbay open through the browser';
      recordJournal(store, { source: 'notify', kind: 'problem', title, detail: failureDetail(error) });
    },
  );
  return (notice) => {
    const url = `http://localhost:${port}${notice.path}`;
    const command = app ? [app, JSON.stringify({ ...notice, url })] : scriptEditorCommand(notice);
    Bun.spawn(command, { stdin: 'ignore', stdout: 'ignore', stderr: 'inherit' });
  };
}

// Each notification sent is journaled, about its ticket.
export function journaledNotifier(store: Store, notify: Notifier): Notifier {
  return (notice) => {
    notify(notice);
    const title = `Notified: ${notice.subtitle}`;
    recordJournal(store, { source: 'notify', kind: 'action', title, detail: notice.body, ticketId: notice.ticketId });
  };
}

// The agent of the ticket stopped on an API error. The notification names the ticket only: the error shows on it.
export function stalledNotice(ticket: StalledTicket): Notice {
  return ticketNotice(ticket.id, ticket.app, 'agent stopped on an error');
}

function noticeOf(handover: Handover): Notice {
  const { ticketId, app } = handover;
  return { ...ticketNotice(ticketId, app, CALLS[handover.kind]), body: app.private ? '' : handover.title };
}

const CALLS: Record<Handover['kind'], string> = {
  question: 'needs your answer',
  request: 'has a request',
  summary: 'is ready for review',
  answer: 'has an answer',
};

// A private app's ticket is named by its id only: a notification shows on a shared screen too.
function ticketNotice(ticketId: string, app: Handover['app'], what: string): Notice {
  return {
    ticketId,
    title: app.private ? 'Stripbay' : app.name,
    subtitle: `${ticketId} ${what}`,
    body: '',
    color: app.color,
    badge: ticketId.charAt(0),
    path: `/t/${ticketId}`,
  };
}

// The texts travel as arguments, never inside the script.
function scriptEditorCommand(notice: Notice): string[] {
  const script = [
    'on run argv',
    'display notification (item 3 of argv) with title (item 1 of argv) subtitle (item 2 of argv)',
    'end run',
  ];
  return ['/usr/bin/osascript', ...script.flatMap((line) => ['-e', line]), notice.title, notice.subtitle, notice.body];
}
