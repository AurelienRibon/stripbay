import type { GroupKey } from './groups';

// Where each ticket of the list sits and how it reads: what the list compares between two refreshes to
// animate the difference rather than jump to it.

export interface Spot {
  group: GroupKey;
  at: SpotAt;
  words: string; // priority, title, description, what it waits for: the row flashes when they change
  stuck: boolean; // its merge waits for the owner
}

// A row; folded into the header of its group; past the rows its group shows, in its Show more button.
export type SpotAt = 'row' | 'head' | 'more';

export type Placement = ReadonlyMap<string, Spot>;

export interface Move {
  id: string;
  from: Spot;
  to: Spot;
}

export interface Diff {
  moves: Move[]; // to another group, into its header or its Show more button or out (outOfOrder: inside it)
  enters: { id: string; to: Spot }[]; // new in the list
  exits: { id: string; from: Spot }[]; // gone from it
  edits: string[]; // same place, new words
  stuck: string[]; // same place, its merge just got stuck
}

export function diffPlacements(before: Placement, after: Placement): Diff {
  const diff: Diff = { moves: [], enters: [], exits: [], edits: [], stuck: [] };
  for (const [id, to] of after) {
    const from = before.get(id);
    if (!from) diff.enters.push({ id, to });
    else if (from.group !== to.group || from.at !== to.at) diff.moves.push({ id, from, to });
    else if (to.stuck && !from.stuck) diff.stuck.push(id);
    else if (from.words !== to.words) diff.edits.push(id);
  }
  for (const [id, from] of before) if (!after.has(id)) diff.exits.push({ id, from });
  return diff;
}

// Where the tickets of a group sit, in its order: rows up to its page, the rest in its Show more button.
// Folded, its header takes in all but the tickets it keeps in sight.
export function placeRows<T>(items: T[], page: number, folded: boolean, inSight: (item: T) => boolean): [T, SpotAt][] {
  let rows = 0;
  return items.map((item) => [item, placeOne(item)]);

  function placeOne(item: T): SpotAt {
    if (folded && !inSight(item)) return 'head';
    if (rows >= page) return folded ? 'head' : 'more';
    rows++;
    return 'row';
  }
}

// Stripbay merged the pull requests of an approved ticket: it says so in place before it leaves.
export function isMerge(move: Move): boolean {
  return move.from.group === 'merging' && move.to.group === 'closed';
}

// The rows that change place inside their group (a new priority), to fly there: all but the longest run of
// rows already in the order of the list, so that as few as possible move. When two rows swap, the one whose
// words changed moves rather than the row it passes. Rows that are not in that order (leaving) do not count.
export function outOfOrder(onScreen: string[], order: string[], edited: ReadonlySet<string>): string[] {
  const ranks = new Map(order.map((id, index) => [id, index]));
  const rows = onScreen.flatMap((id) => {
    const rank = ranks.get(id);
    return rank === undefined ? [] : [{ id, rank, weight: edited.has(id) ? 1 : 2 }];
  });
  if (rows.every((row, index) => (rows[index - 1]?.rank ?? -1) < row.rank)) return [];
  const kept = heaviestRun(rows);
  return rows.filter((row) => !kept.has(row.id)).map((row) => row.id);
}

// Where a ticket goes among the rows on screen: before the first of them that follows it in the order of the
// list. Rows that are not in that order (leaving) do not count.
export function insertionIndex(onScreen: string[], id: string, order: string[]): number {
  const after = new Set(order.slice(order.indexOf(id) + 1));
  const index = onScreen.findIndex((other) => after.has(other));
  return index === -1 ? onScreen.length : index;
}

interface RankedRow {
  id: string;
  rank: number; // in the order of the list
  weight: number;
}

interface Run {
  row: RankedRow;
  weight: number; // of the rows of the run, this one included
  previous: Run | null;
}

// The ids of the rows in increasing rank that weigh the most together.
function heaviestRun(rows: RankedRow[]): Set<string> {
  const runs: Run[] = [];
  for (const row of rows) {
    const previous = heaviest(runs.filter((run) => run.row.rank < row.rank));
    runs.push({ row, weight: row.weight + (previous?.weight ?? 0), previous });
  }
  const kept = new Set<string>();
  for (let run = heaviest(runs); run; run = run.previous) kept.add(run.row.id);
  return kept;
}

function heaviest(runs: Run[]): Run | null {
  return runs.reduce<Run | null>((best, run) => (!best || run.weight > best.weight ? run : best), null);
}
