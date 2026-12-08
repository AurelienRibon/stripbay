import { resolveApp } from '../core/apps';
import { claimNext, findNext, joinTicket } from '../core/claim';
import { readCaller, type AgentCaller, type Caller } from '../core/context';
import { openStore, type Store } from '../core/db';
import { StripbayError } from '../core/errors';
import { listeningSince, listensOn, stopListening } from '../core/listeners';
import { readLiveSessions, type LiveMap } from '../core/live';
import { isCiRed } from '../core/pr-rules';
import { hasWorkedOn } from '../core/sessions';
import { formatStartAt } from '../core/start-time';
import { DEFAULT_EVENTS, hintLine, indent, prLines } from '../core/ticket-text';
import { getTicket, getTicketDetail, listTickets } from '../core/tickets';
import { TICKET_TYPES, type PullRequest, type Ticket, type TicketStatus, type TicketType } from '../core/types';
import { parseEnum } from '../core/validate';
import { expectPositionals, JSON_OPTION, parseCommand } from './args';
import { CLAIM_LISTENER, heardSoFar, leaveWhenInterrupted, listen } from './listen';
import { requestReminders } from './open-requests';
import { renderTicket } from './show';

// stripbay claim <id>... [--force] [--timeout <minutes>]
// Takes the tickets and prints those new to the caller. For an agent it then stays open and listens on them
// (listen.ts): run under a monitor, each print is an event.
export async function claim(args: string[]): Promise<string | void> {
  const { values, positionals } = parseCommand(args, {
    force: { type: 'boolean' },
    timeout: { type: 'string' },
    ...JSON_OPTION,
  });
  expectPositionals('claim', positionals, 1, Infinity);
  const timeoutMs = values.timeout === undefined ? null : parseMinutes(values.timeout) * 60_000;
  const options: ClaimOptions = { force: values.force ?? false, json: values.json ?? false, timeoutMs };
  const store = openStore();
  const live = readLiveSessions();
  const caller = readCaller(live);
  const ids = [...new Set(positionals.map((ref) => getTicket(store, ref).id))];
  if (caller.author === 'agent') {
    leaveWhenInterrupted(() => stopListening(store, caller.sessionId, process.pid, false));
    return agentClaim(store, ids, caller, live, options);
  }
  return renderTickets(store, joinTickets(store, ids, caller, live, options), live, options);
}

// `force` takes over tickets held by another session. `timeoutMs` null: the claim listens for its whole life.
export interface ClaimOptions {
  force: boolean;
  json: boolean;
  timeoutMs: number | null;
}

// The claim of an agent: takes the tickets, tells the session what is new to it, then listens on them.
export async function agentClaim(
  store: Store,
  ids: string[],
  caller: AgentCaller,
  live: LiveMap,
  options: ClaimOptions,
  listener = CLAIM_LISTENER,
): Promise<string | void> {
  const known = ids.filter((id) => hasWorkedOn(store, id, caller.sessionId));
  const missedSome = !listensOn(store, ids, caller.sessionId);
  const since = listeningSince(store, ids, caller.sessionId);
  const heard = await heardSoFar(store, known, caller.sessionId, listener);
  const tickets = renderTickets(store, joinTickets(store, ids, caller, live, options), live, options);
  const standing = missedSome ? prStandings(store, known, live).join('\n') : '';
  // Told at each start: the owner may have allowed a request in the session meanwhile, where Stripbay does not see it.
  const requests = known.flatMap((id) => requestReminders(store, id)).join('\n');
  const said = [tickets, standing, requests].filter(Boolean).join('\n');
  if (said) await listener.say(said);
  return listen(store, ids, caller, { since, heard, timeoutMs: options.timeoutMs }, listener);
}

// stripbay next [app] [-t type] [--claim]
export function next(args: string[]): string {
  const { values, positionals } = parseCommand(args, {
    type: { type: 'string', short: 't' },
    claim: { type: 'boolean' },
    ...JSON_OPTION,
  });
  expectPositionals('next', positionals, 0, 1);
  const store = openStore();
  const app = resolveApp(store, positionals[0], process.cwd());
  const type = values.type === undefined ? undefined : parseEnum(values.type, TICKET_TYPES, 'type');
  const live = readLiveSessions();
  const ticket = values.claim
    ? claimNext(store, app.key, type, readCaller(live), live)
    : findNext(store, app.key, type);
  if (!ticket) return values.json ? 'null' : nothingNext(store, app.key, type, live);
  return renderTicket(store, ticket.id, live, { json: values.json ?? false, events: DEFAULT_EVENTS });
}

const STANDING_HINT =
  'A red CI, a conflict, a thread to resolve: yours to handle. Fix on the branch of the PR and push, then ' +
  'stripbay resolve <thread>... "<reply>". stripbay show <id> has the timeline.';

// Where the pull requests still to merge stand now, on tickets the session knows: it starts listening again,
// and what GitHub said meanwhile is in there. Only those with something to repair: a pull request that waits
// for nothing from the agent would wake it up for nothing. A ticket new to it is printed whole, with them.
function prStandings(store: Store, ids: string[], live: LiveMap): string[] {
  return ids.flatMap((id) => {
    const detail = getTicketDetail(store, id, live);
    const open = { id, prs: detail.prs.filter(isRead), threads: detail.threads };
    const toRepair = open.threads.length > 0 || open.prs.some(needsRepair);
    if (!open.prs.length || !toRepair) return [];
    return [`${id} pull requests now:`, ...prLines(open).map(indent), hintLine(STANDING_HINT)];
  });
}

// Still to merge, and read from GitHub: one not read yet has nothing to tell.
function isRead(pr: PullRequest): boolean {
  return pr.state === 'open' || pr.state === 'draft';
}

function needsRepair(pr: PullRequest): boolean {
  return isCiRed(pr) || pr.mergeable === 'conflicting' || pr.mergeBlocker !== null;
}

const NOT_READY_SHOWN = 5;
const NOT_READY: Partial<Record<TicketStatus, string>> = {
  blocked: 'blocked, waiting for the user',
  review: 'review',
  doing: 'doing',
};

// "No todo bug in brickwise. Not ready: BRICK-4 (blocked, waiting for the user), BRICK-7 (review)."
// A ticket to do that is scheduled comes last: it starts by itself.
function nothingNext(store: Store, appKey: string, type: TicketType | undefined, live: LiveMap): string {
  const statuses: TicketStatus[] = ['blocked', 'review', 'doing', 'todo'];
  const waiting = listTickets(store, { app: appKey, type, statuses }, live)
    .filter((ticket) => ticket.status !== 'todo' || ticket.startAt)
    .sort((a, b) => statuses.indexOf(a.status) - statuses.indexOf(b.status));
  const listed = waiting.slice(0, NOT_READY_SHOWN).map((ticket) => `${ticket.id} (${notReadyLabel(ticket)})`);
  if (waiting.length > NOT_READY_SHOWN) listed.push(`${waiting.length - NOT_READY_SHOWN} more`);
  const none = `No todo ${type ?? 'ticket'} in ${appKey}.`;
  return listed.length ? `${none} Not ready: ${listed.join(', ')}.` : none;
}

function notReadyLabel(ticket: Ticket): string {
  return ticket.startAt ? `starts by itself ${formatStartAt(ticket.startAt)}` : (NOT_READY[ticket.status] ?? '');
}

// The tickets the caller takes: those new to it.
function joinTickets(store: Store, ids: string[], caller: Caller, live: LiveMap, { force }: ClaimOptions): string[] {
  return ids.filter((id) => joinTicket(store, id, caller, live, force));
}

function renderTickets(store: Store, ids: string[], live: LiveMap, { json }: ClaimOptions): string {
  return ids.map((id) => renderTicket(store, id, live, { json, events: DEFAULT_EVENTS })).join('\n\n');
}

function parseMinutes(value: string): number {
  const minutes = Number(value);
  if (Number.isFinite(minutes) && minutes > 0) return minutes;
  throw new StripbayError('invalid', `--timeout expects a number of minutes, got "${value}"`);
}
