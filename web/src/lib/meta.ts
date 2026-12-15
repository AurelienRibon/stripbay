import {
  Bug,
  Check,
  Cog,
  Flag,
  Hand,
  Lightbulb,
  MessageCircleQuestion,
  MessageSquare,
  MessageSquareDashed,
  Puzzle,
  Signpost,
  TriangleAlert,
  Wrench,
  type LucideIcon,
} from 'lucide-vue-next';
import type { EventKind, Priority, TicketStatus, TicketType } from '../../../src/core/types';

// Labels, icons and tones of the enums. Records keyed by the unions, so the compiler checks that
// every value has an entry. Key order is the display order.

// A tone is a semantic hue: see the .tone-* classes in tones.css.
export type Tone = 'amber' | 'violet' | 'green' | 'red' | 'teal' | 'blue' | 'neutral' | 'muted';

interface Meta {
  label: string;
  tone: Tone;
}

interface IconMeta extends Meta {
  icon: LucideIcon;
}

export const STATUS_META: Record<TicketStatus, Meta> = {
  blocked: { label: 'Blocked', tone: 'amber' },
  review: { label: 'In review', tone: 'violet' },
  doing: { label: 'Doing', tone: 'green' },
  todo: { label: 'Todo', tone: 'neutral' },
  backlog: { label: 'Backlog', tone: 'muted' },
  done: { label: 'Done', tone: 'muted' },
  dropped: { label: 'Dropped', tone: 'muted' },
};

export const TYPE_META: Record<TicketType, IconMeta> = {
  bug: { label: 'Bug', tone: 'red', icon: Bug },
  feature: { label: 'Feature', tone: 'blue', icon: Puzzle },
  idea: { label: 'Idea', tone: 'amber', icon: Lightbulb },
  chore: { label: 'Chore', tone: 'neutral', icon: Cog },
};

export const PRIORITY_META: Record<Priority, Meta> = {
  urgent: { label: 'Urgent', tone: 'red' },
  high: { label: 'High', tone: 'neutral' },
  normal: { label: 'Normal', tone: 'neutral' },
  low: { label: 'Low', tone: 'muted' },
};

export const KIND_META: Record<EventKind, IconMeta> = {
  progress: { label: 'Progress', tone: 'green', icon: Check },
  problem: { label: 'Problem', tone: 'red', icon: TriangleAlert },
  solution: { label: 'Solution', tone: 'teal', icon: Wrench },
  decision: { label: 'Decision', tone: 'blue', icon: Signpost },
  question: { label: 'Question', tone: 'amber', icon: MessageCircleQuestion },
  request: { label: 'Request', tone: 'amber', icon: Hand },
  comment: { label: 'Comment', tone: 'neutral', icon: MessageSquare },
  summary: { label: 'Summary', tone: 'violet', icon: Flag },
  aside: { label: 'Side question', tone: 'neutral', icon: MessageSquareDashed },
  system: { label: 'Update', tone: 'muted', icon: Check },
};

export const STATUSES = keys(STATUS_META);
export const TYPES = keys(TYPE_META);
export const PRIORITIES = keys(PRIORITY_META);

export const CLOSED: ReadonlySet<TicketStatus> = new Set(['done', 'dropped']);

// Object.keys loses the key type; the records above are exhaustive, so filtering restores it.
function keys<K extends string>(record: Record<K, unknown>): K[] {
  return Object.keys(record).filter((key): key is K => key in record);
}
