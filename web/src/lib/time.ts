import { ref } from 'vue';

// Shared clock for relative times, so every "3 min ago" on screen moves together.
export const now = ref(Date.now());
setInterval(() => (now.value = Date.now()), 30_000);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function relativeTime(iso: string, at: number): string {
  const time = Date.parse(iso);
  const elapsed = at - time;
  if (elapsed < 45_000) return 'just now';
  if (elapsed < HOUR) return `${Math.round(elapsed / MINUTE)} min ago`;
  if (elapsed < DAY) return `${Math.round(elapsed / HOUR)} h ago`;
  if (isYesterday(time, at)) return 'yesterday';
  if (elapsed < 7 * DAY) return `${Math.max(2, Math.round(elapsed / DAY))} days ago`;
  return shortDate(iso, at);
}

// The same in a column of ages, where "ago" goes without saying: "12 min", "3 h", "yesterday", "5 Dec".
export function age(iso: string, at: number): string {
  return relativeTime(iso, at).replace(' ago', '');
}

// The age of what an agent just did, to the second: "now", "12s ago", "3 min ago".
export function secondsAgo(ms: number): string {
  if (ms < 5_000) return 'now';
  if (ms < MINUTE) return `${Math.floor(ms / 1000)}s ago`;
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min ago`;
  return `${Math.floor(ms / HOUR)} h ago`;
}

// How long something lasts: "34s", "2m 05s", "12 min", "3 h".
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 10) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h`;
}

export function shortDate(iso: string, at: number = Date.now()): string {
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date(at).getFullYear();
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' });
}

export function absoluteTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// The time of day only: "15:28".
export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// "Today", "Yesterday", "Monday 9 Nov": headings of a day-grouped feed.
export function dayLabel(iso: string, at: number): string {
  const date = new Date(iso);
  if (sameDay(date, new Date(at))) return 'Today';
  if (isYesterday(date.getTime(), at)) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
}

// When something to come happens, for a line: "Today 18:00", "Tomorrow 09:00", "Mon 18:00" within the week,
// "30 Nov 18:00" further.
export function startTime(iso: string, at: number): string {
  const time = Date.parse(iso);
  const clock = clockTime(iso);
  const days = dayNumber(time) - dayNumber(at);
  if (days === 0) return `Today ${clock}`;
  if (days === 1) return `Tomorrow ${clock}`;
  const date = new Date(time);
  if (days > 1 && days < 7) return `${date.toLocaleDateString('en-GB', { weekday: 'short' })} ${clock}`;
  return `${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${clock}`;
}

// How long until it happens: "in 40 s", "in 12 min", "in 3 h", "in 4 days".
export function timeUntil(iso: string, at: number): string {
  const left = Date.parse(iso) - at;
  if (left < MINUTE) return `in ${Math.max(0, Math.round(left / 1000))} s`;
  if (left < HOUR) return `in ${Math.round(left / MINUTE)} min`;
  if (left < 2 * DAY) return `in ${Math.round(left / HOUR)} h`;
  return `in ${Math.round(left / DAY)} days`;
}

// The midnight that began the local day of `ms`, as an ISO instant.
export function startOfDay(ms: number): string {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).toISOString();
}

// The time zone the browser shows times in, the owner's: "Europe/Paris".
export function localZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

// "2026-11-28T09:00", what an <input type="datetime-local"> holds: the local wall time, to the minute.
export function localInputValue(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function isYesterday(time: number, at: number): boolean {
  return sameDay(new Date(time), new Date(at - DAY));
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// Days since the epoch, counted at local midnights.
function dayNumber(ms: number): number {
  const date = new Date(ms);
  return Math.round(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / DAY);
}
