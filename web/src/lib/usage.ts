import type { UsageWindow } from '../../../src/core/types';

// A limit of the owner's Claude plan as the sidebar shows it: what is left of it, and of the time of its window.
export interface UsageGauge {
  name: string;
  leftPercent: number; // of the limit, 0 to 100
  timeLeftPercent: number | null; // of the window, null while it is not open
  resetsAt: string | null;
  runsOutAt: string | null; // when the limit runs out at the pace of the window so far, if before it resets
  tone: 'calm' | 'amber' | 'red';
}

// The pace of the first moments of a window says little: no forecast before this share of it is gone.
const FORECAST_FROM = 0.1;
const LOW_PERCENT = 10;

// A window whose reset has passed since the reading is whole again. One without a known reset has no clock.
export function usageGauge(window: UsageWindow, now: number): UsageGauge {
  const startsAt = window.startsAt ? Date.parse(window.startsAt) : null;
  const resetsAt = window.resetsAt ? Date.parse(window.resetsAt) : null;
  if (resetsAt !== null && resetsAt <= now) return renewed(window.name);
  const clock =
    startsAt !== null && resetsAt !== null ? windowClock(window.usedPercent, startsAt, resetsAt, now) : null;
  const leftPercent = 100 - Math.floor(window.usedPercent);
  return {
    name: window.name,
    leftPercent,
    timeLeftPercent: clock?.timeLeftPercent ?? null,
    resetsAt: window.resetsAt,
    runsOutAt: clock?.runsOutAt ?? null,
    tone: leftPercent <= LOW_PERCENT ? 'red' : clock?.runsOutAt ? 'amber' : 'calm',
  };
}

// Next to the name: when the limit runs out ahead of its reset, else when it resets.
export function gaugeMeta(gauge: UsageGauge, now: number): string {
  if (gauge.runsOutAt && gauge.leftPercent > 0) return `runs out ${shortWhen(gauge.runsOutAt, now)}`;
  return gauge.resetsAt ? `resets ${shortWhen(gauge.resetsAt, now)}` : '';
}

// The whole story, on hover.
export function gaugeTitle(gauge: UsageGauge): string {
  const used = `${gauge.name}: ${100 - gauge.leftPercent}% used`;
  if (gauge.timeLeftPercent === null || !gauge.resetsAt) return used;
  const lines = [`${used}, ${100 - gauge.timeLeftPercent}% of the window gone`, `Resets ${longWhen(gauge.resetsAt)}`];
  if (gauge.runsOutAt) lines.push(`At this pace, runs out ${longWhen(gauge.runsOutAt)}`);
  return lines.join('\n');
}

// "18:40" today, "Thu 13:00" another day.
function shortWhen(iso: string, now: number): string {
  const date = new Date(iso);
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date(now).toDateString()) return time;
  return `${date.toLocaleDateString('en-GB', { weekday: 'short' })} ${time}`;
}

function longWhen(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Where the window stands in its time, and when its limit runs out at the pace so far, if before it resets.
function windowClock(
  used: number,
  startsAt: number,
  resetsAt: number,
  now: number,
): Pick<UsageGauge, 'timeLeftPercent' | 'runsOutAt'> {
  const gone = Math.min(1, Math.max(0, (now - startsAt) / (resetsAt - startsAt)));
  const runsOut = used > 0 && gone >= FORECAST_FROM ? startsAt + ((now - startsAt) * 100) / used : null;
  return {
    timeLeftPercent: Math.round((1 - gone) * 100),
    runsOutAt: runsOut !== null && runsOut < resetsAt ? new Date(Math.max(now, runsOut)).toISOString() : null,
  };
}

function renewed(name: string): UsageGauge {
  return { name, leftPercent: 100, timeLeftPercent: null, resetsAt: null, runsOutAt: null, tone: 'calm' };
}
