import { StripbayError } from './errors';

// The time a scheduled ticket starts, as the owner writes and reads it: a wall time in a time zone, the one of this
// machine unless he names another. Stored as an ISO 8601 UTC string, like every timestamp.

// "2026-11-28 09:00", "2026-11-28T09:00 America/New_York", "2026-11-28 09:00 +01:00", "2026-11-28 14:00 UTC".
export function parseStartAt(text: string): string {
  const match = START_AT.exec(text.trim());
  if (!match) throw new StripbayError('invalid', `"${text}" is not a start time, write it like "2026-11-28 09:00"`);
  const [year, month, day, hour, minute] = match.slice(1, 6).map(Number) as [number, number, number, number, number];
  const wall: WallTime = { year, month, day, hour, minute };
  const zone = resolveZone(match[6]?.trim() ?? '');
  const utc = toUtc(wall, zone);
  // A day the month does not have, or a time the clocks skip as they move forward, reads another time once converted.
  const back = wallTime(utc, zone);
  if (WALL_FIELDS.some((field) => back[field] !== wall[field])) {
    throw new StripbayError('invalid', `${text.trim()} does not exist${match[6] ? '' : ` in ${ownerZone()}`}`);
  }
  return new Date(utc).toISOString();
}

// "2026-11-28 09:00 Europe/Paris": in the owner's zone, which it names.
export function formatStartAt(iso: string, zone: string = ownerZone()): string {
  const { year, month, day, hour, minute } = wallTime(Date.parse(iso), { name: zone });
  return `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)} ${zone}`;
}

export function ownerZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

// A zone by its IANA name, or a fixed offset from UTC in milliseconds.
type Zone = { name: string } | { offset: number };

const START_AT = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(\s.*|Z|[+-]\d{2}:?\d{2})?$/;
const OFFSET = /^([+-])(\d{2}):?(\d{2})$/;
const WALL_FIELDS = ['year', 'month', 'day', 'hour', 'minute'] as const;

function resolveZone(text: string): Zone {
  if (!text) return { name: ownerZone() };
  if (text === 'Z' || text.toUpperCase() === 'UTC') return { offset: 0 };
  const offset = OFFSET.exec(text);
  if (offset) return { offset: (offset[1] === '-' ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) * 60_000 };
  try {
    return { name: new Intl.DateTimeFormat('en-US', { timeZone: text }).resolvedOptions().timeZone };
  } catch {
    throw new StripbayError('invalid', `Unknown time zone "${text}": give its IANA name, like America/New_York`);
  }
}

// The instant, in milliseconds, at which the zone's clocks read the wall time. For a named zone: its offset at a
// first guess, then at the instant that gives, which differ only across a change of the clocks.
function toUtc(wall: WallTime, zone: Zone): number {
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
  if ('offset' in zone) return asUtc - zone.offset;
  const guess = asUtc - offsetAt(asUtc, zone);
  return asUtc - offsetAt(guess, zone);
}

// How far ahead of UTC the zone's clocks are at the instant, in milliseconds.
function offsetAt(utc: number, zone: Zone): number {
  const wall = wallTime(utc, zone);
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute) - Math.floor(utc / 60_000) * 60_000;
}

function wallTime(utc: number, zone: Zone): WallTime {
  if ('offset' in zone) {
    const date = new Date(utc + zone.offset);
    const [year, month, day] = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
    return { year, month, day, hour: date.getUTCHours(), minute: date.getUTCMinutes() };
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone.name,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(new Date(utc));
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((found) => found.type === type)?.value);
  return { year: part('year'), month: part('month'), day: part('day'), hour: part('hour'), minute: part('minute') };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}
