import type { App, TicketBrief } from '../../../src/core/types';
import type { Box, Size } from './popover-spot';

// A ticket id being typed in a text field completes in two steps: capitals into the prefix of an app ("S" gives
// "STOIC-"), then its digits into one of the app's tickets ("STOIC-1" gives "STOIC-12").

export interface PrefixStep {
  kind: 'prefix';
  start: number; // where what is typed starts in the text, and where what completes it is written
  end: number; // the caret
  typed: string; // "ST"
}

export interface NumberStep {
  kind: 'number';
  start: number;
  end: number;
  prefix: string; // "STOIC"
  digits: string; // "1", empty right after the dash
}

export type IdStep = PrefixStep | NumberStep;

// What stands before the caret, when it is the start of a ticket id: capitals that start a known prefix, or a known
// prefix and its dash. Glued to a word or a dash on either side (a branch name, a caret inside a word), it is not.
export function idStepAt(text: string, caret: number, prefixes: readonly string[]): IdStep | null {
  if (/^[\w-]/.test(text.slice(caret))) return null;
  const match = /(?<![\w-])([A-Z][A-Z0-9]*)(?:-(\d*))?$/.exec(text.slice(0, caret));
  if (!match) return null;
  const [, typed = '', digits] = match;
  const span = { start: match.index, end: caret };
  if (digits !== undefined) return prefixes.includes(typed) ? { kind: 'number', ...span, prefix: typed, digits } : null;
  return prefixes.some((prefix) => prefix.startsWith(typed)) ? { kind: 'prefix', ...span, typed } : null;
}

// The apps whose prefix starts as typed, the app on screen first: its tickets are the likeliest to be named.
export function appsStarting<A extends Pick<App, 'key' | 'prefix'>>(
  typed: string,
  apps: readonly A[],
  onScreen: string | null,
): A[] {
  const starting = apps.filter((app) => app.prefix.startsWith(typed));
  return starting.sort((a, b) => Number(b.key === onScreen) - Number(a.key === onScreen));
}

// The tickets whose number starts as typed, in the order given (newest first), the one typed in full before them:
// Enter on an id written by hand keeps it.
export function ticketsNumbered(digits: string, briefs: readonly TicketBrief[]): TicketBrief[] {
  const numbered = briefs.filter((brief) => numberOf(brief.id).startsWith(digits));
  return numbered.sort((a, b) => Number(numberOf(b.id) === digits) - Number(numberOf(a.id) === digits));
}

// The first option of a list that shows a few at a time and follows the one walked to: it moves only when that
// one would leave the list.
export function windowStart(start: number, active: number, size: number): number {
  return Math.min(Math.max(start, active - size + 1), active);
}

export interface DropSpot {
  side: 'below' | 'above';
  top: number;
  left: number;
}

const GAP = 4; // between the line being typed and the panel
const MARGIN = 8; // from the edges of the viewport

// Where the panel of the completions opens: under what is typed, its left edge on its first letter, or above it
// when there is more room there. It stays inside the viewport.
export function dropSpot(typed: Box, panel: Size, viewport: Size): DropSpot {
  const roomBelow = viewport.height - typed.bottom - GAP - MARGIN;
  const roomAbove = typed.top - GAP - MARGIN;
  const side = roomBelow >= panel.height || roomBelow >= roomAbove ? 'below' : 'above';
  return {
    side,
    top: side === 'below' ? typed.bottom + GAP : typed.top - GAP - panel.height,
    left: Math.max(MARGIN, Math.min(typed.left, viewport.width - panel.width - MARGIN)),
  };
}

function numberOf(ticketId: string): string {
  return ticketId.slice(ticketId.lastIndexOf('-') + 1);
}
