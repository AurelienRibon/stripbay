import { describe, expect, test } from 'bun:test';
import { splitTicketIds } from '../web/src/lib/ticket-refs';

const PREFIXES = ['DOCK', 'ST', 'STOIC'];

function ids(text: string): string[] {
  return splitTicketIds(text, PREFIXES).flatMap((piece) => (piece.ticketId ? [piece.ticketId] : []));
}

describe('ticket ids in a text', () => {
  test('split the text around each id, nothing lost', () => {
    const pieces = splitTicketIds('Comme DOCK-57, puis (STOIC-3).', PREFIXES);
    expect(pieces).toEqual([
      { text: 'Comme ' },
      { text: 'DOCK-57', ticketId: 'DOCK-57' },
      { text: ', puis (' },
      { text: 'STOIC-3', ticketId: 'STOIC-3' },
      { text: ').' },
    ]);
    expect(splitTicketIds('DOCK-1', PREFIXES)).toEqual([{ text: 'DOCK-1', ticketId: 'DOCK-1' }]);
  });

  test('only carry a known prefix, typed in capitals', () => {
    expect(ids('UTF-8, SHA-256, ISO-8601, dock-12')).toEqual([]);
    expect(ids('ST-4 and STOIC-12, not STO-1')).toEqual(['ST-4', 'STOIC-12']);
  });

  test('stand alone: glued to a word or a dash, they are part of something else', () => {
    expect(ids('DOCK-70-ticket-refs, XDOCK-1, DOCK-1a, ST-DOCK-2, DOCK-3_x')).toEqual([]);
    expect(ids('DOCK-1/DOCK-2 et « DOCK-3 » : DOCK-4!')).toEqual(['DOCK-1', 'DOCK-2', 'DOCK-3', 'DOCK-4']);
  });
});
