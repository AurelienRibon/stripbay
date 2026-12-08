import { describe, expect, test } from 'bun:test';
import type { TicketBrief } from '../src/core/types';
import { appsStarting, dropSpot, idStepAt, ticketsNumbered, windowStart } from '../web/src/lib/id-completion';

const PREFIXES = ['BAY', 'ST', 'STORM'];

// The caret is at the end of the text, or where "|" stands.
function step(typed: string) {
  const caret = typed.includes('|') ? typed.indexOf('|') : typed.length;
  return idStepAt(typed.replace('|', ''), caret, PREFIXES);
}

function brief(id: string): TicketBrief {
  return { id, type: 'bug', status: 'todo', priority: 'normal', title: `Ticket ${id}` };
}

describe('a ticket id being typed', () => {
  test('starts with capitals that start the prefix of an app', () => {
    expect(step('See S')).toEqual({ kind: 'prefix', start: 4, end: 5, typed: 'S' });
    expect(step('BA')).toEqual({ kind: 'prefix', start: 0, end: 2, typed: 'BA' });
    expect(step('(STORM')).toEqual({ kind: 'prefix', start: 1, end: 6, typed: 'STORM' });
    expect(step('See X')).toBeNull();
    expect(step('See s')).toBeNull();
    expect(step('Do')).toBeNull();
  });

  test('goes on with the digits of a ticket, once a known prefix has its dash', () => {
    expect(step('Like BAY-')).toEqual({ kind: 'number', start: 5, end: 9, prefix: 'BAY', digits: '' });
    expect(step('Like ST-12')).toEqual({ kind: 'number', start: 5, end: 10, prefix: 'ST', digits: '12' });
    expect(step('UTF-8')).toBeNull();
    expect(step('STO-1')).toBeNull();
    expect(step('BAY-12 ')).toBeNull();
  });

  test('stands alone: glued to a word or a dash, it is part of something else', () => {
    expect(step('fix-D')).toBeNull();
    expect(step('myBAY-1')).toBeNull();
    expect(step('BAY-12-')).toBeNull();
    expect(step('D|OCK-12')).toBeNull();
    expect(step('BAY-1|2')).toBeNull();
    expect(step('S| and more')).toEqual({ kind: 'prefix', start: 0, end: 1, typed: 'S' });
    expect(step('BAY-1|, then')).toMatchObject({ kind: 'number', digits: '1' });
  });
});

describe('what completes it', () => {
  const apps = [
    { key: 'stripbay', prefix: 'BAY' },
    { key: 'st', prefix: 'ST' },
    { key: 'storm', prefix: 'STORM' },
  ];

  test('the apps whose prefix starts as typed, the app on screen first', () => {
    expect(appsStarting('S', apps, null).map((app) => app.prefix)).toEqual(['ST', 'STORM']);
    expect(appsStarting('S', apps, 'storm').map((app) => app.prefix)).toEqual(['STORM', 'ST']);
    expect(appsStarting('STO', apps, 'stripbay').map((app) => app.prefix)).toEqual(['STORM']);
    expect(appsStarting('X', apps, null)).toEqual([]);
  });

  test('the tickets whose number starts as typed, newest first', () => {
    const briefs = ['BAY-171', 'BAY-170', 'BAY-21', 'BAY-17', 'BAY-2', 'BAY-1'].map(brief);
    const ids = (digits: string) => ticketsNumbered(digits, briefs).map((ticket) => ticket.id);
    expect(ids('')).toEqual(['BAY-171', 'BAY-170', 'BAY-21', 'BAY-17', 'BAY-2', 'BAY-1']);
    expect(ids('2')).toEqual(['BAY-2', 'BAY-21']);
    expect(ids('17')).toEqual(['BAY-17', 'BAY-171', 'BAY-170']); // typed in full: Enter keeps it
    expect(ids('170')).toEqual(['BAY-170']);
    expect(ids('9')).toEqual([]);
  });
});

describe('the few options shown at a time', () => {
  test('follow the one walked to, and move only when it would leave them', () => {
    expect(windowStart(0, 0, 4)).toBe(0);
    expect(windowStart(0, 3, 4)).toBe(0);
    expect(windowStart(0, 4, 4)).toBe(1);
    expect(windowStart(1, 2, 4)).toBe(1);
    expect(windowStart(1, 0, 4)).toBe(0);
    expect(windowStart(0, 119, 4)).toBe(116); // round to the oldest
    expect(windowStart(116, 0, 4)).toBe(0);
  });
});

describe('where the completions open', () => {
  const viewport = { width: 1000, height: 600 };
  const panel = { width: 300, height: 200 };

  test('under what is typed, its left edge on the first letter', () => {
    const typed = { left: 120, right: 120, top: 100, bottom: 120 };
    expect(dropSpot(typed, panel, viewport)).toEqual({ side: 'below', top: 124, left: 120 });
  });

  test('above it when only there is room, and inside the viewport', () => {
    const typed = { left: 900, right: 900, top: 500, bottom: 520 };
    expect(dropSpot(typed, panel, viewport)).toEqual({ side: 'above', top: 296, left: 692 });
  });
});
