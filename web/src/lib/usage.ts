import type { UsageWindow } from '../../../src/core/types';

// A limit of the owner's Claude plan as the sidebar shows it: what is left of it, and of the time of its window.
export interface UsageGauge {
  name: string;
  leftPercent: number; // of the limit, 0 to 100
  timeLeftPercent: number | null; // of the window, null when its reset is not known
  resetsAt: string | null;
  tone: 'calm' | 'amber' | 'red';
}

// Amber: less of the limit is left than of the time, it goes faster than the clock. The first moments of a window
// say little about its pace: no amber before this share of the window is gone.
const PACE_FROM_PERCENT = 10;
const LOW_PERCENT = 10;

// A window whose reset has passed since the reading is whole again. One without a known reset has no clock.
export function usageGauge(window: UsageWindow, now: number): UsageGauge {
  const startsAt = window.startsAt ? Date.parse(window.startsAt) : null;
  const resetsAt = window.resetsAt ? Date.parse(window.resetsAt) : null;
  if (resetsAt !== null && resetsAt <= now) return renewed(window.name);
  const timeLeftPercent = startsAt !== null && resetsAt !== null ? timeLeft(startsAt, resetsAt, now) : null;
  const leftPercent = 100 - Math.floor(window.usedPercent);
  const ahead = timeLeftPercent !== null && timeLeftPercent <= 100 - PACE_FROM_PERCENT && leftPercent < timeLeftPercent;
  return {
    name: window.name,
    leftPercent,
    timeLeftPercent,
    resetsAt: window.resetsAt,
    tone: leftPercent <= LOW_PERCENT ? 'red' : ahead ? 'amber' : 'calm',
  };
}

// Under the ring: "13:00" today, "Thu 13:00" another day.
export function resetTime(gauge: UsageGauge, now: number): string {
  if (!gauge.resetsAt) return '';
  const date = new Date(gauge.resetsAt);
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date(now).toDateString()) return time;
  return `${date.toLocaleDateString('en-GB', { weekday: 'short' })} ${time}`;
}

// The whole story, on hover.
export function gaugeTitle(gauge: UsageGauge): string {
  const used = `${gauge.name}: ${100 - gauge.leftPercent}% used`;
  if (gauge.timeLeftPercent === null || !gauge.resetsAt) return used;
  return `${used}, ${100 - gauge.timeLeftPercent}% of the window gone\nResets ${longWhen(gauge.resetsAt)}`;
}

function timeLeft(startsAt: number, resetsAt: number, now: number): number {
  const gone = Math.min(1, Math.max(0, (now - startsAt) / (resetsAt - startsAt)));
  return Math.round((1 - gone) * 100);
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

function renewed(name: string): UsageGauge {
  return { name, leftPercent: 100, timeLeftPercent: null, resetsAt: null, tone: 'calm' };
}
