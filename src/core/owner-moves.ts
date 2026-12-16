import type { Store } from './db';
import { deletedTickets, type DeletedTicket } from './deleted-tickets';
import { actionKind } from './owner-actions';
import { SCHEDULE_REMOVED } from './pending-agent';
import { endedRequest } from './request-rules';
import { RESET } from './reset-rules';
import { parseStatusChange } from './status-rules';
import { CREATED } from './tickets';
import type { EventKind, OwnerMove, OwnerMoveKind, StatusChange } from './types';
import { NO_LONGER_WAITING, waitingSince } from './waiting';

// What the owner last did on the tickets of an app, for its page to remind him: the ticket he wrote last, the one
// he answered, approved, set aside, or deleted. One move per gesture: a ticket he came back to has several, and
// approving it hides nothing he did on it before. A gesture often writes several events (sending a ticket back: his
// comment, the change of status, its agent resumed): those of a ticket that follow each other within GESTURE_MS are
// one move, named after what matters most in it.
// What Stripbay writes in his name without him acting on the ticket is no move: its rewrite, its tags.

const GESTURE_MS = 10_000;
const WORDS_MAX = 280;
const EVENTS_READ = 500; // at a time

// Newest first.
export function listOwnerMoves(store: Store, app: string, limit: number): OwnerMove[] {
  const moves = [
    ...lastGestures(store, app, limit).map(gestureMove),
    ...deletedTickets(store, app, limit).map(deletedMove),
  ];
  return moves.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

// What names a gesture: the first of these lines it holds, and on a line what he did last. A change of status
// that follows from what he did with the agent (one he stopped leaves its ticket to do) does not name it. A ticket
// he writes is created, whatever comes with it (its schedule, its agent), unless he closes it at once.
const NAMES_IT: OwnerMoveKind[][] = [
  ['approved', 'dropped', 'sent back', 'answered'],
  ['created'],
  ['allowed', 'refused', 'handled'],
  ['launched', 'resumed', 'stopped', 'agent deleted'],
  ['scheduled'],
  ['waiting', 'took back'],
  ['status'],
  ['moved'],
  ['reset'],
  ['asked'],
  ['commented'],
  ['unscheduled'],
];

// How the timeline titles what the owner does with an agent, each followed by what tells it apart: launch.ts,
// resume.ts, delete-agent.ts, schedule.ts. Only the setup of a launch and the time of a schedule are worth telling.
const AGENT_TITLES: { prefix: string; kind: OwnerMoveKind; told: boolean }[] = [
  { prefix: 'Agent launched: ', kind: 'launched', told: true },
  { prefix: 'Agent resumed: ', kind: 'resumed', told: false },
  { prefix: 'Agent stopped: ', kind: 'stopped', told: false },
  { prefix: 'Agent deleted: ', kind: 'agent deleted', told: false },
  { prefix: 'Agent scheduled for ', kind: 'scheduled', told: true },
];
const MOVED = 'Moved from '; // move.ts

interface OwnerEventRow {
  id: number;
  ticket_id: string;
  kind: EventKind;
  title: string;
  body: string;
  created_at: string;
  ticket_title: string;
}

// The events of one gesture, newest first.
interface Gesture {
  rows: OwnerEventRow[];
  from: number; // when its first event was written
}

// What an event of a gesture tells of it.
interface Told {
  kind: OwnerMoveKind;
  row: OwnerEventRow;
  change: StatusChange | null;
  about: string;
}

// The last gestures of the owner, newest first. His events are read newest first, and no further than those
// gestures need.
function lastGestures(store: Store, app: string, limit: number): Gesture[] {
  const gestures: Gesture[] = [];
  const open = new Map<string, Gesture>(); // the oldest gesture of each ticket so far: older events may join it
  let oldest = Infinity; // when the oldest event kept was written
  for (const row of ownerEvents(store, app)) {
    const at = Date.parse(row.created_at);
    if (gestures.length === limit && oldest - at > GESTURE_MS) break;
    if (!isWords(row) && !told(row, false)) continue;
    let gesture = open.get(row.ticket_id);
    if (!gesture || gesture.from - at > GESTURE_MS) {
      if (gestures.length === limit) continue;
      gesture = { rows: [], from: at };
      gestures.push(gesture);
      open.set(row.ticket_id, gesture);
    }
    gesture.rows.push(row);
    gesture.from = at;
    oldest = Math.min(oldest, at);
  }
  return gestures;
}

// Page by page: the moves asked for seldom need more than the first.
function* ownerEvents(store: Store, app: string): Generator<OwnerEventRow> {
  const page = store.db.query<OwnerEventRow, [string, number, number]>(
    `SELECT e.id, e.ticket_id, e.kind, e.title, e.body, e.created_at, t.title AS ticket_title
     FROM events e JOIN tickets t ON t.id = e.ticket_id
     WHERE t.app = ? AND e.author = 'user' AND e.id < ? ORDER BY e.id DESC LIMIT ?`,
  );
  for (let before = Number.MAX_SAFE_INTEGER; ;) {
    const rows = page.all(app, before, EVENTS_READ);
    yield* rows;
    const last = rows.at(-1);
    if (!last || rows.length < EVENTS_READ) return;
    before = last.id;
  }
}

function gestureMove({ rows }: Gesture): OwnerMove {
  const [last] = rows;
  if (!last) throw new Error('A gesture holds an event');
  const said = rows.find(isWords);
  const named = rows
    .flatMap((row) => told(row, said !== undefined) ?? [])
    .sort((a, b) => rank(a.kind) - rank(b.kind))[0];
  // The question he asked on the side is what he wrote, when it names the gesture.
  const written = named?.kind === 'asked' ? named.row : said;
  return {
    kind: named?.kind ?? 'commented',
    ticketId: last.ticket_id,
    ticketTitle: last.ticket_title,
    eventId: (written ?? named?.row ?? last).id,
    change: named?.change ?? null,
    words: written ? excerpt(written) : '',
    about: named?.about ?? '',
    at: last.created_at,
  };
}

function deletedMove(ticket: DeletedTicket): OwnerMove {
  return {
    kind: 'deleted',
    ticketId: ticket.ticketId,
    ticketTitle: ticket.title,
    eventId: null,
    change: null,
    words: '',
    about: '',
    at: ticket.deletedAt,
  };
}

// What a system event or a side question tells of the gesture it is part of, null when nothing. `withWords`: the
// owner wrote something with it, which says what a change of status is.
function told(row: OwnerEventRow, withWords: boolean): Told | null {
  const tell = (kind: OwnerMoveKind, about = '', change: StatusChange | null = null): Told => ({
    kind,
    row,
    change,
    about,
  });
  if (row.kind === 'aside') return tell('asked');
  if (row.kind !== 'system') return null;
  if (row.title === CREATED) return tell('created');
  const change = parseStatusChange(row.title);
  if (change) return tell(statusKind(change, withWords), '', change);
  const ended = endedRequest(row);
  if (ended) return tell(ended.ending, ended.title);
  const reason = waitingSince(row.title);
  if (reason !== null) return tell('waiting', reason);
  if (row.title === NO_LONGER_WAITING) return tell('took back');
  if (row.title === SCHEDULE_REMOVED) return tell('unscheduled');
  if (row.title.startsWith(MOVED)) return tell('moved', row.title.slice(MOVED.length));
  if (row.title === RESET) return tell('reset');
  const agent = AGENT_TITLES.find(({ prefix }) => row.title.startsWith(prefix));
  return agent ? tell(agent.kind, agent.told ? row.title.slice(agent.prefix.length) : '') : null;
}

function rank(kind: OwnerMoveKind): number {
  return NAMES_IT.findIndex((line) => line.includes(kind));
}

// As the agent of the ticket is told it (owner-actions.ts).
function statusKind(change: StatusChange, withWords: boolean): OwnerMoveKind {
  const kind = actionKind(change, withWords);
  return kind === 'approved' || kind === 'dropped' || kind === 'sent back' || kind === 'answered' ? kind : 'status';
}

// A comment, or any journal entry the owner wrote himself. A question asked on the side is no word on what he does
// with the ticket: it tells a move of its own.
function isWords(row: OwnerEventRow): boolean {
  return row.kind !== 'system' && row.kind !== 'aside';
}

// What he wrote on one line, its start when it is long.
function excerpt(row: OwnerEventRow): string {
  const line = `${row.title} ${row.body}`.replace(/\s+/g, ' ').trim();
  return line.length > WORDS_MAX ? `${line.slice(0, WORDS_MAX).trimEnd()}…` : line;
}
