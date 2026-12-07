import { describe, expect, test } from 'bun:test';
import { eventRef, parseEventRef } from '../src/core/event-refs';

describe('event references', () => {
  test('are written e<id>, never with a # GitHub would take for a pull request', () => {
    expect(eventRef(2651)).toBe('e2651');
  });

  test('are read back as written, as a bare number or with a #', () => {
    expect(['e2651', 'E2651', '2651', '#2651', ' e2651 '].map(parseEventRef)).toEqual([2651, 2651, 2651, 2651, 2651]);
    expect(['', 'e', 'ex12', '12a', 'STORM-12', 'e-12'].map(parseEventRef)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});
