import { stripbayPort } from '../core/config';
import { formatStartAt } from '../core/start-time';
import type { AppWithCounts, TicketStatus, TicketSummary } from '../core/types';

// Plain text meant to be read by LLM agents: terse, no colors, one line per ticket.

const OPEN_STATUSES: TicketStatus[] = ['backlog', 'todo', 'doing', 'blocked', 'review'];

export function formatTicketList(tickets: TicketSummary[]): string {
  if (!tickets.length) return 'No tickets.';
  const idWidth = Math.max(...tickets.map((ticket) => ticket.id.length));
  return tickets.map((ticket) => ticketLine(ticket, idWidth)).join('\n');
}

export function formatApps(apps: AppWithCounts[]): string {
  if (!apps.length) return 'No apps. Create one with: stripbay app add <key> --name <name> --prefix <PREFIX>';
  const keyWidth = Math.max(...apps.map((app) => app.key.length));
  const prefixWidth = Math.max(...apps.map((app) => app.prefix.length));
  return apps.map((app) => appLine(app, keyWidth, prefixWidth)).join('\n');
}

export function uiUrl(path = '/'): string {
  return `http://localhost:${stripbayPort()}${path}`;
}

export function toJson(value: unknown): string {
  return JSON.stringify(value);
}

function ticketLine(ticket: TicketSummary, idWidth: number): string {
  const counts = [plural(ticket.eventCount, 'event'), plural(ticket.artifactCount, 'artifact')].filter(Boolean);
  const suffix = counts.length ? `  (${counts.join(', ')})` : '';
  const columns = [
    ticket.id.padEnd(idWidth),
    ticket.type.padEnd(7),
    ticket.priority.padEnd(6),
    ticket.status.padEnd(7),
  ];
  const starts = ticket.startAt ? `  starts ${formatStartAt(ticket.startAt)}` : '';
  const waits = ticket.waiting ? `  waiting${ticket.waiting.reason ? `: ${ticket.waiting.reason}` : ''}` : '';
  return `${columns.join('  ')}  ${ticket.title}${suffix}${starts}${waits}`;
}

function appLine(app: AppWithCounts, keyWidth: number, prefixWidth: number): string {
  const counts = OPEN_STATUSES.filter((status) => app.counts[status] > 0)
    .map((status) => `${app.counts[status]} ${status}`)
    .join(', ');
  const paths = app.paths.length ? app.paths.join(', ') : 'no path';
  const columns = [
    app.key.padEnd(keyWidth),
    app.prefix.padEnd(prefixWidth),
    `${app.name} (${counts || 'no open ticket'})`,
    ...(app.private ? ['private'] : []),
    ...(app.manualMerge ? ['manual merge'] : []),
    ...(app.tags.length ? [`tags: ${app.tags.map((tag) => tag.name).join(', ')}`] : []),
  ];
  return `${columns.join('  ')}  ${paths}`;
}

function plural(count: number, noun: string): string {
  if (count === 0) return '';
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
