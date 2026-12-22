import { artifactPath } from './artifacts';
import { formatConclusion } from './conclusions';
import { eventRef } from './event-refs';
import { forgeName, isRecheckingConflict, SHORT_SHA, threadLines } from './pr-rules';
import { isOpenRequest } from './request-rules';
import { scheduleLabel } from './schedule';
import type { Artifact, LocalMerge, PullRequest, TicketDetail, TicketEvent, TicketSession } from './types';

// A ticket as plain text meant to be read by LLM agents: what `stripbay show` prints, and what an agent
// launched by the server gets in its prompt.

// The entries `claim` and `show` print by default: the end of the timeline.
export const DEFAULT_EVENTS = 10;

// A markdown document: the ticket's facts under its title, then a section for its description, the instructions of
// its app, what it came to once closed, and its timeline. `eventLimit`: the last entries people wrote, without the events Stripbay records (status
// and tag changes, the text the ticket was rewritten from, its pull requests and sessions): noise to an agent.
// 'all': every event.
export function formatTicketDetail(detail: TicketDetail, home: string, eventLimit: number | 'all'): string {
  const whole = eventLimit === 'all';
  const told = whole ? detail.events : detail.events.filter((event) => event.kind !== 'system');
  const shown = whole ? told : told.slice(Math.max(0, told.length - eventLimit));
  const sections = [
    factsSection(detail),
    descriptionSection(detail, shown, home),
    instructionsSection(detail),
    conclusionSection(detail),
    timelineSection(detail.id, shown, told.length, whole, home),
  ];
  return sections.filter((section) => section !== null).join('\n\n');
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

// What to do about the lines above, told apart from what people wrote, indented the same way.
export function hintLine(hint: string): string {
  return indent(`→ ${hint}`);
}

// Where the pull requests of the ticket stand, each followed by its review threads still to resolve, whole.
export function prLines(detail: Pick<TicketDetail, 'id' | 'prs' | 'threads'>): string[] {
  return detail.prs.flatMap((pr) => {
    const threads = detail.threads.filter((thread) => thread.prUrl === pr.url);
    return [prLine(pr, detail.id, threads.length), ...threads.flatMap(threadLines).map(indent)];
  });
}

// The title, then one fact per line.
function factsSection(detail: TicketDetail): string {
  const lines = [`# ${detail.id} [${detail.type} · ${detail.priority} · ${detail.status}] ${detail.title}`, ''];
  lines.push(
    fieldsLine(detail),
    ...scheduleLines(detail),
    ...waitingLines(detail),
    ...prLines(detail),
    ...localMergeLines(detail),
    ...requestLines(detail),
  );
  lines.push(datesLine(detail));
  if (detail.sessions.length) lines.push(`sessions: ${detail.sessions.map(sessionLabel).join(' · ')}`);
  return lines.join('\n');
}

// Files given with the ticket sit on its first event: they stay listed when the timeline leaves it out.
function descriptionSection(detail: TicketDetail, shown: TicketEvent[], home: string): string | null {
  const [first] = detail.events;
  const given = first && !shown.includes(first) ? first.artifacts : [];
  const parts = [nestHeadings(detail.body.trim(), 2), given.map((artifact) => artifactLine(artifact, home)).join('\n')];
  return section('## Description', parts);
}

// What the owner tells every agent on the tickets of the app: whoever reads the ticket, launched by Stripbay or
// told in a terminal to take it, learns them with it.
function instructionsSection(detail: Pick<TicketDetail, 'app' | 'agentInstructions'>): string | null {
  const heading = `## Instructions of the owner for every ${detail.app} ticket`;
  return section(heading, [nestHeadings(detail.agentInstructions.trim(), 2)]);
}

// What a ticket closed as done came to (conclusions.ts): whoever reads it later learns it without its timeline.
function conclusionSection({ conclusion }: Pick<TicketDetail, 'conclusion'>): string | null {
  if (!conclusion?.content) return null;
  const at = conclusion.writtenAt ? ` on ${shortDate(conclusion.writtenAt)}` : '';
  const heading = `## Conclusion (written by a language model${at}, from the timeline and the last words of the agent)`;
  return section(heading, [formatConclusion(conclusion.content)]);
}

// Says what the events left out are, so that an agent knows it misses nothing it needs.
function timelineSection(id: string, shown: TicketEvent[], told: number, whole: boolean, home: string): string {
  if (!told) return '## Timeline\n\nNo entries yet.';
  const cut = shown.length < told ? `last ${shown.length} of ${told} entries; ` : '';
  const heading = whole
    ? '## Timeline'
    : `## Timeline (${cut}every event, status and tag changes too: stripbay show ${id} --events all)`;
  return [heading, ...shown.map((event) => eventSection(event, home))].join('\n\n');
}

function eventSection(event: TicketEvent, home: string): string {
  const head = `### ${eventRef(event.id)} ${shortDate(event.createdAt)} ${kindLabel(event)} (${event.author}) ${event.title}`;
  const files = event.artifacts.map((artifact) => artifactLine(artifact, home)).join('\n');
  return [head, nestHeadings(event.body.trim(), 3), files, asideAnswer(event)].filter(Boolean).join('\n\n');
}

// What a side question of the owner got for an answer. No session was told of it: whoever reads the ticket learns
// here what was said, and that it asks for nothing.
function asideAnswer({ aside }: TicketEvent): string {
  if (!aside) return '';
  const thread = aside.follows === null ? '' : `A follow-up of the side question ${eventRef(aside.follows)}. `;
  const copy = `a copy of the session ${aside.sessionId.slice(0, 8)}`;
  if (aside.answer !== null) {
    const told = `${thread}Answered on the side by ${copy}. No session was told of this exchange, and it asks for nothing:`;
    return `${told}\n\n${nestHeadings(aside.answer.trim(), 3)}`;
  }
  if (aside.asking) return `${thread}Being answered on the side by ${copy}.`;
  return `${thread}Not answered: ${aside.error ?? 'no reason given'}`;
}

// A heading and its non-empty parts, or null when it has nothing to show.
function section(heading: string, parts: string[]): string | null {
  const filled = parts.filter(Boolean);
  return filled.length ? [heading, ...filled].join('\n\n') : null;
}

// Moves the headings of markdown written by someone `depth` levels down, so that they sit under the section that
// holds it. Fenced code is left as it is.
function nestHeadings(markdown: string, depth: number): string {
  let fence = '';
  return markdown
    .split('\n')
    .map((line) => {
      const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (marker && (!fence || (marker[0] === fence[0] && marker.length >= fence.length))) {
        fence = fence ? '' : marker;
        return line;
      }
      if (fence) return line;
      return line.replace(/^ {0,3}(#{1,6})(?=\s|$)/, (_, hashes: string) =>
        '#'.repeat(Math.min(6, hashes.length + depth)),
      );
    })
    .join('\n');
}

// The requests still calling for the owner, whatever the part of the timeline printed: the agent that made
// them closes them once it no longer needs him.
function requestLines(detail: Pick<TicketDetail, 'events'>): string[] {
  return detail.events.filter(isOpenRequest).map((request) => `open request: ${eventRef(request.id)} ${request.title}`);
}

// The tags the app allows come along: an agent fixes wrong or missing ones from them.
function fieldsLine(detail: TicketDetail): string {
  const tags = detail.tags.join(', ') || '-';
  const allowed = detail.appTags.length ? ` (app tags: ${detail.appTags.join(', ')})` : '';
  return `app: ${detail.app} · branch: ${detail.branch ?? '-'} · tags: ${tags}${allowed}`;
}

// "scheduled: 2026-11-28 09:00 Europe/Paris, Opus at xhigh effort": Stripbay launches that agent then.
function scheduleLines(detail: TicketDetail): string[] {
  const label = scheduleLabel(detail);
  return label ? [`scheduled: ${label} (Stripbay launches it then, stripbay next leaves it)`] : [];
}

// "waiting since 12-07 11:00: the colleague's review of the PR": the owner set it aside, it calls for nobody
// meanwhile.
function waitingLines({ waiting }: TicketDetail): string[] {
  if (!waiting) return [];
  return [
    `waiting since ${shortDate(waiting.since)}${waiting.reason ? `: ${waiting.reason}` : ''} (set aside by the owner)`,
  ];
}

// "pr: #12 open · CI passing · review approved · 2 threads to resolve · https://github.com/o/r/pull/12"
function prLine(pr: PullRequest, ticketId: string, threads: number): string {
  const facts = [`#${pr.number} ${pr.state}`];
  if (pr.state === 'open' || pr.state === 'draft') {
    if (pr.checks !== 'none') facts.push(`CI ${pr.checks}${pr.ciFixingSince ? ', being fixed' : ''}`);
    if (pr.review !== 'none') facts.push(`review ${pr.review.replaceAll('_', ' ')}`);
    if (pr.mergeable === 'conflicting') facts.push('conflict');
    if (threads) facts.push(`${threads} ${threads === 1 ? 'thread' : 'threads'} to resolve`);
  }
  if (isRecheckingConflict(pr)) facts.push(`not merged yet: ${forgeName(pr.url)} is checking for conflicts`);
  else if (pr.mergeBlocker) facts.push(`NOT MERGED: ${pr.mergeBlocker}${pr.fixingSince ? ', being fixed' : ''}`);
  const others = pr.links.map((link) => link.ticketId).filter((id) => id !== ticketId);
  if (others.length) facts.push(`shared with ${others.join(', ')}`);
  return `pr: ${[...facts, pr.url].join(' · ')}`;
}

// "merge: storm-12-chart into main, NOT MERGED: conflict": its branch, where there is no GitHub (local-merges.ts).
function localMergeLines({ localMerge: merge }: TicketDetail): string[] {
  return merge ? [`merge: ${merge.branch} into ${merge.base}, ${localMergeState(merge)}`] : [];
}

function localMergeState(merge: LocalMerge): string {
  if (merge.mergedAt) return merge.mergeCommit ? `merged as ${merge.mergeCommit.slice(0, SHORT_SHA)}` : 'merged';
  if (merge.blocker) return `NOT MERGED: ${merge.blocker}${merge.fixingSince ? ', being fixed' : ''}`;
  return merge.approved ? 'approved, Stripbay merges it' : 'Stripbay merges it once the owner approves';
}

function datesLine(detail: TicketDetail): string {
  const closed = detail.closedAt ? ` · closed ${shortDate(detail.closedAt)}` : '';
  return `created ${shortDate(detail.createdAt)} by ${detail.createdBy} · updated ${shortDate(detail.updatedAt)}${closed}`;
}

function sessionLabel(session: TicketSession): string {
  const name = session.live?.name ?? session.name;
  const stopped = session.live?.apiError ? ', stopped on an API error' : '';
  const state = session.live ? `running, ${session.live.status}${stopped}` : 'ended';
  return `${name ? `"${name}" ` : ''}${session.sessionId.slice(0, 8)} (${state})`;
}

// A request says whether it still calls for the owner.
function kindLabel(event: TicketEvent): string {
  if (event.kind === 'aside') return 'side question';
  if (event.kind !== 'request') return event.kind;
  return event.handled ? `request, handled by ${event.handled.by}` : 'request, open';
}

// Local time, MM-DD HH:mm.
export function shortDate(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
