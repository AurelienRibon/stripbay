import { describe, expect, test } from 'bun:test';
import { splitRefs, type RefSources } from '../web/src/lib/refs';
import { eventLocation, eventOfHash } from '../web/src/ticket/eventAddress';

const PULLS = 'https://github.com/acme/docket/pull';
const SOURCES: RefSources = { ticketPrefixes: ['DOCK', 'ST', 'STORM'], pullsUrl: PULLS };

function refs(text: string, sources: RefSources = SOURCES): string[] {
  return splitRefs(text, sources).flatMap((piece) => (piece.ref ? [piece.text] : []));
}

describe('ticket ids in a text', () => {
  test('split the text around each id, nothing lost', () => {
    const pieces = splitRefs('Comme DOCK-57, puis (STORM-3).', SOURCES);
    expect(pieces).toEqual([
      { text: 'Comme ' },
      { text: 'DOCK-57', ref: { kind: 'ticket', href: '/t/DOCK-57' } },
      { text: ', puis (' },
      { text: 'STORM-3', ref: { kind: 'ticket', href: '/t/STORM-3' } },
      { text: ').' },
    ]);
    expect(splitRefs('DOCK-1', SOURCES)).toEqual([{ text: 'DOCK-1', ref: { kind: 'ticket', href: '/t/DOCK-1' } }]);
  });

  test('only carry a known prefix, typed in capitals', () => {
    expect(refs('UTF-8, SHA-256, ISO-8601, dock-12')).toEqual([]);
    expect(refs('ST-4 and STORM-12, not STO-1')).toEqual(['ST-4', 'STORM-12']);
  });

  test('stand alone: glued to a word or a dash, they are part of something else', () => {
    expect(refs('DOCK-70-ticket-refs, XDOCK-1, DOCK-1a, ST-DOCK-2, DOCK-3_x')).toEqual([]);
    expect(refs('DOCK-1/DOCK-2 et « DOCK-3 » : DOCK-4!')).toEqual(['DOCK-1', 'DOCK-2', 'DOCK-3', 'DOCK-4']);
  });
});

describe('pull request numbers in a text', () => {
  test('link to the pull request of the repository', () => {
    expect(splitRefs('Ferme la PR #52, comme DOCK-71.', SOURCES)).toEqual([
      { text: 'Ferme la PR ' },
      { text: '#52', ref: { kind: 'pr', href: `${PULLS}/52` } },
      { text: ', comme ' },
      { text: 'DOCK-71', ref: { kind: 'ticket', href: '/t/DOCK-71' } },
      { text: '.' },
    ]);
    expect(refs('(#1), #2: #3/#4')).toEqual(['#1', '#2', '#3', '#4']);
  });

  test('stand alone: glued to something, they are part of it', () => {
    expect(refs('C#1, page#4, ##5, #6a, #7-fix, #x, &#8')).toEqual([]);
  });

  test('stay text when the repository is unknown', () => {
    expect(refs('PR #52 for DOCK-1', { ...SOURCES, pullsUrl: null })).toEqual(['DOCK-1']);
    expect(refs('PR #52 for DOCK-1', { ticketPrefixes: [], pullsUrl: PULLS })).toEqual(['#52']);
  });
});

describe('event ids in a text', () => {
  test('link to the address that finds their ticket', () => {
    expect(splitRefs('Vu en e139, pour DOCK-3.', SOURCES)).toEqual([
      { text: 'Vu en ' },
      { text: 'e139', ref: { kind: 'event', href: '/e/139' } },
      { text: ', pour ' },
      { text: 'DOCK-3', ref: { kind: 'ticket', href: '/t/DOCK-3' } },
      { text: '.' },
    ]);
  });

  test('stand alone: glued to something, they are part of it', () => {
    expect(refs('1e10, e2e, ae12, e12a, e-12, e12-fix, E12, #e12, e')).toEqual([]);
    expect(refs('(e1), e2: e3/e4')).toEqual(['e1', 'e2', 'e3', 'e4']);
  });

  test('are found whatever the app', () => {
    expect(refs('e1 and #2', { ticketPrefixes: [], pullsUrl: null })).toEqual(['e1']);
  });
});

describe('the address of an event', () => {
  test('is its entry on the page of its ticket', () => {
    expect(eventLocation({ id: 2838, ticketId: 'DOCK-160' })).toEqual({ path: '/t/DOCK-160', hash: '#e2838' });
    expect(eventOfHash('#e2838')).toBe(2838);
  });

  test('is read from nothing else', () => {
    for (const hash of ['', '#', '#2838', '#e', '#e12a', '#E12', 'e12']) expect(eventOfHash(hash)).toBeNull();
  });
});
