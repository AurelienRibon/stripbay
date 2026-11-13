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

function isYesterday(time: number, at: number): boolean {
  return sameDay(new Date(time), new Date(at - DAY));
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
