import { describe, expect, test } from 'bun:test';
import type { UsageWindow } from '../src/core/types';
import { gaugeMeta, gaugeTitle, usageGauge } from '../web/src/lib/usage';

const HOUR = 3600_000;
const START = Date.parse('2026-11-12T12:00:00Z');
const WEEK: Omit<UsageWindow, 'usedPercent'> = {
  name: 'Week',
  startsAt: '2026-11-12T12:00:00.000Z',
  resetsAt: '2026-11-19T12:00:00.000Z',
};

describe('Claude usage gauges', () => {
  test('a window going slower than the clock lasts until it resets', () => {
    const gauge = usageGauge({ ...WEEK, usedPercent: 40.6 }, START + 84 * HOUR);
    expect(gauge).toEqual({
      name: 'Week',
      leftPercent: 60,
      timeLeftPercent: 50,
      resetsAt: WEEK.resetsAt,
      runsOutAt: null,
      tone: 'calm',
    });
    expect(gaugeMeta(gauge, START + 84 * HOUR)).toMatch(/^resets Thu \d\d:00$/);
  });

  test('a window going faster than the clock says when it runs out at that pace', () => {
    const now = START + 84 * HOUR;
    const gauge = usageGauge({ ...WEEK, usedPercent: 60 }, now);
    expect(gauge.tone).toBe('amber');
    expect(gauge.runsOutAt).toBe(new Date(START + 140 * HOUR).toISOString());
    expect(gaugeMeta(gauge, now)).toMatch(/^runs out Wed \d\d:00$/);
    expect(gaugeTitle(gauge)).toContain('60% used, 50% of the window gone');
    expect(gaugeTitle(gauge)).toContain('At this pace, runs out Wed 18 Nov');
  });

  test('the first moments of a window make no forecast, the last tenth of a limit is red', () => {
    expect(usageGauge({ ...WEEK, usedPercent: 9 }, START + 8 * HOUR).runsOutAt).toBeNull();
    const low = usageGauge({ ...WEEK, usedPercent: 92 }, START + 160 * HOUR);
    expect(low).toMatchObject({ leftPercent: 8, tone: 'red' });
    const empty = usageGauge({ ...WEEK, usedPercent: 100 }, START + 160 * HOUR);
    expect(gaugeMeta(empty, START + 160 * HOUR)).toMatch(/^resets /);
  });

  test('a limit without a known reset has no clock, one whose reset has passed is whole again', () => {
    const timeless = usageGauge({ name: 'Fable', usedPercent: 30, startsAt: null, resetsAt: null }, START);
    expect(timeless).toMatchObject({ leftPercent: 70, timeLeftPercent: null, runsOutAt: null, tone: 'calm' });
    expect(gaugeMeta(timeless, START)).toBe('');
    expect(gaugeTitle(timeless)).toBe('Fable: 30% used');
    const over = usageGauge({ ...WEEK, usedPercent: 98 }, START + 169 * HOUR);
    expect(over).toMatchObject({ leftPercent: 100, timeLeftPercent: null, tone: 'calm' });
  });
});
