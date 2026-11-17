import { describe, expect, test } from 'bun:test';
import type { UsageWindow } from '../src/core/types';
import { gaugeTitle, resetTime, usageGauge } from '../web/src/lib/usage';

const HOUR = 3600_000;
const START = Date.parse('2026-11-12T12:00:00Z');
const RESET = Date.parse('2026-11-19T12:00:00Z');
const WEEK: Omit<UsageWindow, 'usedPercent'> = {
  name: 'Week',
  startsAt: '2026-11-12T12:00:00.000Z',
  resetsAt: '2026-11-19T12:00:00.000Z',
};

describe('Claude usage gauges', () => {
  test('a limit with more left than time left is calm', () => {
    const now = START + 84 * HOUR;
    const gauge = usageGauge({ ...WEEK, usedPercent: 40.6 }, now);
    expect(gauge).toEqual({
      name: 'Week',
      leftPercent: 60,
      timeLeftPercent: 50,
      resetsAt: WEEK.resetsAt,
      tone: 'calm',
    });
    expect(resetTime(gauge, now)).toMatch(/^Thu \d\d:00$/);
    expect(gaugeTitle(gauge)).toStartWith('Week: 40% used, 50% of the window gone\nResets Thu 19 Nov');
  });

  test('a limit going faster than the clock is amber, once the window is under way', () => {
    expect(usageGauge({ ...WEEK, usedPercent: 60 }, START + 84 * HOUR).tone).toBe('amber');
    expect(usageGauge({ ...WEEK, usedPercent: 9 }, START + 8 * HOUR).tone).toBe('calm');
  });

  test('the last tenth of a limit is red', () => {
    expect(usageGauge({ ...WEEK, usedPercent: 92 }, START + 160 * HOUR)).toMatchObject({ leftPercent: 8, tone: 'red' });
  });

  test('a reset later today shows its time alone', () => {
    const now = RESET - 2 * HOUR;
    expect(resetTime(usageGauge({ ...WEEK, usedPercent: 50 }, now), now)).toMatch(/^\d\d:00$/);
  });

  test('a limit without a known reset has no clock, one whose reset has passed is whole again', () => {
    const timeless = usageGauge({ name: 'Fable', usedPercent: 30, startsAt: null, resetsAt: null }, START);
    expect(timeless).toMatchObject({ leftPercent: 70, timeLeftPercent: null, tone: 'calm' });
    expect(resetTime(timeless, START)).toBe('');
    expect(gaugeTitle(timeless)).toBe('Fable: 30% used');
    const over = usageGauge({ ...WEEK, usedPercent: 98 }, RESET + HOUR);
    expect(over).toMatchObject({ leftPercent: 100, timeLeftPercent: null, tone: 'calm' });
  });
});
