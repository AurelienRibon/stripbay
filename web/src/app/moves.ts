import {
  CalendarClock,
  CalendarX2,
  CircleStop,
  Hand,
  Hourglass,
  Import,
  MessageSquare,
  MessageSquareDashed,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  type LucideIcon,
} from 'lucide-vue-next';
import type { OwnerMove, OwnerMoveKind } from '../../../src/core/types';
import { STATUS_META, type Tone } from '../lib/meta';

// How a move of the owner reads on the page of its app: a few words, and the mark of what he did.

// status: the glyph of the status he moved the ticket to, when that is all the move is. An agent move takes the icon
// of the button that does it, whatever the agent, and a ticket he wrote the one of New ticket.
export type MoveMark = { icon: LucideIcon; tone: Tone } | 'status';

export function moveLabel(move: OwnerMove): string {
  if (move.kind === 'approved') return approvalLabel(move);
  if (move.kind === 'status' && move.change) return `Moved to ${STATUS_META[move.change.to].label}`;
  return LABELS[move.kind];
}

export function moveMark(move: OwnerMove): MoveMark {
  return MARKS[move.kind];
}

// What the row says under its label: what he wrote, else what the label leaves untold.
export function moveDetail(move: OwnerMove): string {
  if (move.words) return move.words;
  return move.kind === 'moved' ? `From ${move.about}` : move.about;
}

// Done approves by itself; approved to doing, its agent follows up on what he wrote.
function approvalLabel({ change }: OwnerMove): string {
  if (change?.prsLeftOpen) return 'Closed, PR left open';
  return change?.to === 'doing' ? 'Approved, sent back' : 'Approved';
}

const LABELS: Record<OwnerMoveKind, string> = {
  created: 'Created',
  approved: 'Approved',
  'sent back': 'Sent back',
  answered: 'Answered',
  dropped: 'Dropped',
  status: 'Moved',
  commented: 'Commented',
  asked: 'Asked on the side',
  handled: 'Handled a request',
  allowed: 'Allowed a request',
  refused: 'Refused a request',
  waiting: 'Set aside, waiting',
  'took back': 'Took back from waiting',
  launched: 'Launched',
  resumed: 'Resumed its agent',
  stopped: 'Stopped its agent',
  'agent deleted': 'Deleted its agent',
  scheduled: 'Scheduled its start',
  unscheduled: 'Removed its schedule',
  moved: 'Moved here',
  reset: 'Reset',
  deleted: 'Deleted',
};

const WORDS: MoveMark = { icon: MessageSquare, tone: 'muted' };
const REQUEST: MoveMark = { icon: Hand, tone: 'amber' };
const WAIT: MoveMark = { icon: Hourglass, tone: 'teal' };
const START: MoveMark = { icon: Play, tone: 'muted' };

const MARKS: Record<OwnerMoveKind, MoveMark> = {
  created: { icon: Plus, tone: 'muted' },
  approved: 'status',
  'sent back': { icon: Undo2, tone: 'muted' },
  answered: WORDS,
  dropped: 'status',
  status: 'status',
  commented: WORDS,
  asked: { icon: MessageSquareDashed, tone: 'muted' },
  handled: REQUEST,
  allowed: REQUEST,
  refused: REQUEST,
  waiting: WAIT,
  'took back': { icon: Hourglass, tone: 'muted' },
  launched: START,
  resumed: START,
  stopped: { icon: CircleStop, tone: 'muted' },
  'agent deleted': { icon: Trash2, tone: 'muted' },
  scheduled: { icon: CalendarClock, tone: 'muted' },
  unscheduled: { icon: CalendarX2, tone: 'muted' },
  moved: { icon: Import, tone: 'muted' },
  reset: { icon: RotateCcw, tone: 'muted' },
  deleted: { icon: Trash2, tone: 'muted' },
};
