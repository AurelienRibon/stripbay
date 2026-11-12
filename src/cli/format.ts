import { artifactPath } from '../core/artifacts';
import { docketPort } from '../core/config';
import type {
  AppWithCounts,
  Artifact,
  PullRequest,
  TicketDetail,
  TicketEvent,
  TicketSession,
  TicketStatus,
  TicketSummary,
} from '../core/types';

// Plain text meant to be read by LLM agents: terse, no colors, one line per ticket.

const OPEN_STATUSES: TicketStatus[] = ['backlog', 'todo', 'doing', 'blocked', 'review'];

export function formatTicketList(tickets: TicketSummary[]): string {
  if (!tickets.length) return 'No tickets.';
  const idWidth = Math.max(...tickets.map((ticket) => ticket.id.length));
  return tickets.map((ticket) => ticketLine(ticket, idWidth)).join('\n');
}

export function formatTicketDetail(detail: TicketDetail, home: string, eventLimit: number | 'all'): string {
  const total = detail.events.length;
  const shown = eventLimit === 'all' ? detail.events : detail.events.slice(Math.max(0, total - eventLimit));
  const lines = [`${detail.id} [${detail.type} · ${detail.priority} · ${detail.status}] ${detail.title}`];
  lines.push(fieldsLine(detail), ...detail.prs.map((pr) => prLine(pr, detail.id)), datesLine(detail));
  if (detail.sessions.length) lines.push(`sessions: ${detail.sessions.map(sessionLabel).join(' · ')}`);
  if (detail.body.trim()) lines.push('', detail.body.trim());
  // Files given with the ticket sit on its first event: they stay listed when the timeline leaves it out.
  const given = shown.length < total ? (detail.events[0]?.artifacts ?? []) : [];
  if (given.length) lines.push('', ...given.map((artifact) => artifactLine(artifact, home)));
  lines.push('', timelineHeader(shown.length, total));
  for (const event of shown) lines.push(...eventLines(event, home));
  return lines.join('\n');
}

export function formatApps(apps: AppWithCounts[]): string {
  if (!apps.length) return 'No apps. Create one with: docket app add <key> --name <name> --prefix <PREFIX>';
  const keyWidth = Math.max(...apps.map((app) => app.key.length));
  const prefixWidth = Math.max(...apps.map((app) => app.prefix.length));
  return apps.map((app) => appLine(app, keyWidth, prefixWidth)).join('\n');
}

export function uiUrl(path = '/'): string {
  return `http://localhost:${docketPort()}${path}`;
}

export function toJson(value: unknown): string {
  return JSON.stringify(value);
}

// Local time, MM-DD HH:mm.
export function shortDate(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// One artifact of an event: the link, or the stored file's path for the agent to open.
export function artifactLine(artifact: Artifact, home: string): string {
  if (artifact.kind === 'link') {
    return artifact.name === artifact.url ? `link: ${artifact.url}` : `link: ${artifact.name} → ${artifact.url}`;
  }
  const caption = artifact.caption ? ` "${artifact.caption}"` : '';
  return `artifact: ${artifact.name} (${artifact.kind})${caption} → ${artifactPath(home, artifact)}`;
}

export function indent(line: string): string {
  return `    ${line}`;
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
  return `${columns.join('  ')}  ${ticket.title}${suffix}`;
}

function fieldsLine(detail: TicketDetail): string {
  const tags = detail.tags.join(', ') || '-';
  return `app: ${detail.app} · branch: ${detail.branch ?? '-'} · tags: ${tags}`;
}

// "pr: #12 open · CI passing · review approved · https://github.com/o/r/pull/12"
function prLine(pr: PullRequest, ticketId: string): string {
  const facts = [`#${pr.number} ${pr.state}`];
  if (pr.state === 'open' || pr.state === 'draft') {
    if (pr.checks !== 'none') facts.push(`CI ${pr.checks}`);
    if (pr.review !== 'none') facts.push(`review ${pr.review.replaceAll('_', ' ')}`);
    if (pr.mergeable === 'conflicting') facts.push('conflict');
  }
  if (pr.mergeBlocker) facts.push(`NOT MERGED: ${pr.mergeBlocker}`);
  const others = pr.links.map((link) => link.ticketId).filter((id) => id !== ticketId);
  if (others.length) facts.push(`shared with ${others.join(', ')}`);
  return `pr: ${[...facts, pr.url].join(' · ')}`;
}

function datesLine(detail: TicketDetail): string {
  const closed = detail.closedAt ? ` · closed ${shortDate(detail.closedAt)}` : '';
  return `created ${shortDate(detail.createdAt)} by ${detail.createdBy} · updated ${shortDate(detail.updatedAt)}${closed}`;
}

function sessionLabel(session: TicketSession): string {
  const name = session.live?.name ?? session.name;
  const state = session.live ? `running, ${session.live.status}` : 'ended';
  return `${name ? `"${name}" ` : ''}${session.sessionId.slice(0, 8)} (${state})`;
}

function timelineHeader(shown: number, total: number): string {
  return shown < total ? `Timeline (last ${shown} of ${total}, use --events all):` : 'Timeline:';
}

function eventLines(event: TicketEvent, home: string): string[] {
  const head = `#${event.id} ${shortDate(event.createdAt)} ${event.kind} (${event.author}) ${event.title}`;
  const body = event.body.trim() ? event.body.trim().split('\n').map(indent) : [];
  return [head, ...body, ...event.artifacts.map((artifact) => indent(artifactLine(artifact, home)))];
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
  ];
  return `${columns.join('  ')}  ${paths}`;
}

function plural(count: number, noun: string): string {
  if (count === 0) return '';
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
