import { describe, expect, test } from 'bun:test';
import type { GroupKey } from '../web/src/app/groups';
import { diffPlacements, insertionIndex, isMerge, outOfOrder, type Spot } from '../web/src/app/placement';

function spot(group: GroupKey, extra: Partial<Spot> = {}): Spot {
  return { group, row: true, words: 'normal\nTitle\n', stuck: false, ...extra };
}

describe('list placement diff', () => {
  test('a ticket approved moves from In review to Merging, then merges into Closed', () => {
    const approved = diffPlacements(new Map([['A-1', spot('review')]]), new Map([['A-1', spot('merging')]]));
    expect(approved.moves).toEqual([{ id: 'A-1', from: spot('review'), to: spot('merging') }]);
    const [merged] = diffPlacements(new Map([['A-1', spot('merging')]]), new Map([['A-1', spot('closed')]])).moves;
    expect(merged && isMerge(merged)).toBe(true);
  });

  test('folding into the header of its group is a move, staying put is not', () => {
    const before = new Map([
      ['A-1', spot('closed')],
      ['A-2', spot('todo')],
    ]);
    const after = new Map([
      ['A-1', spot('closed', { row: false })],
      ['A-2', spot('todo')],
    ]);
    expect(diffPlacements(before, after).moves.map((move) => move.id)).toEqual(['A-1']);
  });

  test('new and gone tickets enter and exit', () => {
    const diff = diffPlacements(new Map([['A-1', spot('todo')]]), new Map([['A-2', spot('backlog')]]));
    expect(diff.enters).toEqual([{ id: 'A-2', to: spot('backlog') }]);
    expect(diff.exits).toEqual([{ id: 'A-1', from: spot('todo') }]);
  });

  test('a merge getting stuck shakes the row rather than flashing it, new words flash it', () => {
    const diff = diffPlacements(
      new Map([
        ['A-1', spot('merging')],
        ['A-2', spot('todo')],
      ]),
      new Map([
        ['A-1', spot('merging', { stuck: true, words: 'changed' })],
        ['A-2', spot('todo', { words: 'urgent\nTitle\n' })],
      ]),
    );
    expect(diff.stuck).toEqual(['A-1']);
    expect(diff.edits).toEqual(['A-2']);
  });

  test('a ticket whose new priority puts it elsewhere in its group moves, not the rows it passes', () => {
    const none = new Set<string>();
    expect(outOfOrder(['A-50', 'A-5'], ['A-5', 'A-50'], new Set(['A-50']))).toEqual(['A-50']);
    expect(outOfOrder(['A-1', 'A-2'], ['A-2', 'A-1'], new Set(['A-2']))).toEqual(['A-2']);
    expect(outOfOrder(['A-1', 'A-2', 'A-3', 'A-4'], ['A-4', 'A-1', 'A-2', 'A-3'], none)).toEqual(['A-4']);
    expect(outOfOrder(['A-1', 'A-2', 'A-3', 'A-4'], ['A-2', 'A-3', 'A-4', 'A-1'], none)).toEqual(['A-1']);
  });

  test('rows already in order, and rows leaving the group, stay put', () => {
    expect(outOfOrder(['A-1', 'GONE', 'A-2'], ['A-1', 'A-2'], new Set(['A-1', 'A-2']))).toEqual([]);
    expect(outOfOrder(['GONE', 'A-2', 'A-1'], ['A-1', 'A-2'], new Set(['A-1']))).toEqual(['A-1']);
  });

  test('a moving ticket lands before the first row that follows it, leaving rows aside', () => {
    expect(insertionIndex(['A-1', 'A-3'], 'A-2', ['A-1', 'A-2', 'A-3'])).toBe(1);
    expect(insertionIndex(['A-1', 'A-3'], 'A-0', ['A-0', 'A-1', 'A-3'])).toBe(0);
    expect(insertionIndex(['A-1', 'GONE'], 'A-2', ['A-1', 'A-2'])).toBe(2);
  });
});
