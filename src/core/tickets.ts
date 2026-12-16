import type { SQLQueryBindings } from 'bun:sqlite';
import { getApp } from './apps';
import {
  attachmentName,
  checkAttachments,
  removeTicketArtifacts,
  storeAttachments,
  type Attachment,
} from './artifacts';
import { conclusionOf, expectConclusion } from './conclusions';
import { callerSessionId, type Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { rememberDeleted } from './deleted-tickets';
import { StripbayError } from './errors';
import { insertEvent, listEvents } from './events';
import type { LiveMap } from './live';
import { localMergeOf, setLocalApproval } from './local-merges';
import { isUnmerged } from './pr-rules';
import { openThreads } from './pr-threads';
import { dropOrphanPrs, MERGE_BLOCKED_SQL, prsByTicket, setPrApproval, ticketPrs } from './prs';
import { dropSchedule, parsePendingAgent } from './pending-agent';
import { endRequests, openRequestSql } from './requests';
import { pendingRewriteOf } from './rewrite';
import { recordAgent, sessionsByTicket, ticketSessions } from './sessions';
import { statusChangeTitle } from './status-rules';
import { inAppOrder, tagChangeTitle, tagNames } from './tag-rules';
import {
  PRIORITIES,
  type App,
  type Author,
  type EventKind,
  type NewTicket,
  type Priority,
  type Ticket,
  type TicketBrief,
  type TicketDetail,
  type PullRequest,
  type TicketPatch,
  type TicketSession,
  type TicketStatus,
  type TicketSummary,
  type TicketType,
} from './types';
import { parseStringList, requireText } from './validate';

export interface TicketFilter {
  app?: string; // App.key
  statuses?: TicketStatus[];
  type?: TicketType;
  tag?: string;
  search?: string;
  openOnly?: boolean; // everything but done and dropped
  mergeBlocked?: boolean; // approved, with a pull request Stripbay could not merge and no agent is fixing
  requesting?: boolean; // with a request of its agent still calling for the owner
  closedSince?: string; // closed at that time (ISO) or later
}

const CLOSED_STATUSES: ReadonlySet<TicketStatus> = new Set(['done', 'dropped']);

// The first entry of every timeline.
export const CREATED = 'Created';

// `attachments` (screenshots pasted with the ticket) are kept on its "Created" event. With them, the title may be
// left empty: the rewrite writes it from what they show.
export function createTicket(store: Store, input: NewTicket, caller: Caller, attachments: Attachment[] = []): Ticket {
  const app = getApp(store, input.app);
  const title = newTitle(input.title, attachments);
  checkAttachments(attachments);
  const type = input.type ?? 'feature';
  const status = newStatus(input, type);
  return writeTx(store, () => {
    const at = nowIso();
    const seq = allocateSeq(store, app.key);
    const id = `${app.prefix}-${seq}`;
    store.db
      .query(
        `INSERT INTO tickets
           (id, app, seq, type, status, priority, title, body, tags, created_by, created_at, updated_at, closed_at,
            pending_rewrite, pending_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        app.key,
        seq,
        type,
        status,
        input.priority ?? 'normal',
        title,
        input.body ?? '',
        JSON.stringify(allowedTags(app, input.tags ?? [])),
        caller.author,
        at,
        at,
        CLOSED_STATUSES.has(status) ? at : null,
        pendingRewriteOf(input),
        input.agent ? JSON.stringify(input.agent) : null,
      );
    const created = insertEvent(store, id, { kind: 'system', title: CREATED }, caller, at);
    storeAttachments(store, id, created, attachments, at);
    return getTicket(store, id);
  });
}

// A ticket pasted without a word is named after its files until the rewrite titles it, or for good without one.
function newTitle(typed: string, attachments: Attachment[]): string {
  const [first] = attachments;
  if (typed.trim() || !first) return requireText(typed, 'Title');
  return attachments.length === 1 ? `Attached ${attachmentName(first)}` : `Attached ${attachments.length} files`;
}

// An idea waits in the backlog, unless an agent starts on it right away: that ticket is to do.
function newStatus(input: NewTicket, type: TicketType): TicketStatus {
  if (input.agent) return 'todo';
  return input.status ?? (type === 'idea' ? 'backlog' : 'todo');
}

// Ticket ids are case-insensitive on input: "storm-12" finds STORM-12. The id a ticket had under a former
// prefix of its app finds it too.
export function getTicket(store: Store, ref: string): Ticket {
  const id = ref.trim().toUpperCase();
  const parts = /^([A-Z][A-Z0-9]*)-(\d+)$/.exec(id);
  if (!parts) {
    const fixed = /^([A-Z]+)(\d+)$/.exec(id);
    const example = fixed ? `${fixed[1]}-${fixed[2]}` : 'STORM-12';
    throw new StripbayError('not_found', `"${ref.trim()}" is not a ticket id, ids look like ${example}`);
  }
  const row =
    store.db.query<TicketRow, [string]>('SELECT * FROM tickets WHERE id = ?').get(id) ??
    ticketByFormerId(store, parts[1] ?? '', Number(parts[2]));
  if (!row) throw new StripbayError('not_found', `Ticket ${id} not found`);
  return toTicket(row);
}

export function getTicketDetail(store: Store, ref: string, live: LiveMap): TicketDetail {
  const ticket = getTicket(store, ref);
  const app = getApp(store, ticket.app);
  return {
    ...ticket,
    appTags: app.tags.map((tag) => tag.name),
    agentInstructions: app.agentInstructions,
    events: listEvents(store, ticket.id),
    sessions: ticketSessions(store, ticket.id, live),
    prs: ticketPrs(store, ticket.id),
    threads: openThreads(store, ticket.id),
    localMerge: localMergeOf(store, ticket.id),
    conclusion: conclusionOf(store, ticket),
  };
}

// Sorted by priority, then app, the most recent first. The text search ignores case and accents ("etat" finds
// "État"), which SQLite's lower() cannot do beyond ASCII, so it runs on the rows.
export function listTickets(store: Store, filter: TicketFilter, live: LiveMap): TicketSummary[] {
  const { where, params } = filterSql(filter);
  const rows = store.db
    .query<SummaryRow, SQLQueryBindings[]>(
      `SELECT t.*,
         (SELECT count(*) FROM events e WHERE e.ticket_id = t.id AND e.kind != 'system') AS event_count,
         (SELECT count(*) FROM artifacts a WHERE a.ticket_id = t.id) AS artifact_count,
         (SELECT count(*) FROM events r WHERE r.ticket_id = t.id AND ${openRequestSql('r')}) AS open_requests,
         last.kind AS last_kind, last.title AS last_title, last.created_at AS last_at
       FROM tickets t
       LEFT JOIN events last ON last.id =
         (SELECT max(id) FROM events WHERE ticket_id = t.id AND kind NOT IN ('system', 'aside'))
       ${where}
       ORDER BY ${priorityRankSql('t.priority')}, t.app, t.seq DESC`,
    )
    .all(...params)
    .filter((row) => !filter.search || matchesSearch(row, filter.search));
  const ticketIds = rows.map((row) => row.id);
  const sessions = sessionsByTicket(store, ticketIds, live);
  const prs = prsByTicket(store, ticketIds);
  return rows.map((row) => toSummary(row, sessions.get(row.id) ?? [], prs.get(row.id) ?? []));
}

// Every ticket of an app as a reference to it shows it, newest first: what completes an id being typed.
export function listTicketBriefs(store: Store, appRef: string): TicketBrief[] {
  return store.db
    .query<TicketBrief, [string]>(
      'SELECT id, type, status, priority, title FROM tickets WHERE app = ? ORDER BY seq DESC',
    )
    .all(getApp(store, appRef).key);
}

export function updateTicket(store: Store, ref: string, patch: TicketPatch, caller: Caller): Ticket {
  return writeTx(store, () => {
    const at = nowIso();
    const id = getTicket(store, ref).id;
    recordAgent(store, id, caller, at); // before the update, so an explicit branch in the patch wins
    const ticket = getTicket(store, id);
    const next = applyPatch(ticket, patch, getApp(store, ticket.app));
    store.db
      .query(
        `UPDATE tickets
         SET title = ?, body = ?, type = ?, priority = ?, tags = ?, branch = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(next.title, next.body, next.type, next.priority, JSON.stringify(next.tags), next.branch, at, ticket.id);
    if (!sameTags(ticket.tags, next.tags)) {
      insertEvent(store, ticket.id, { kind: 'system', title: tagChangeTitle(ticket.tags, next.tags) }, caller, at);
    }
    if (patch.approve && patch.status !== 'doing') {
      throw new StripbayError('invalid', 'approve goes with status doing: done approves by itself');
    }
    if (patch.leavePrsOpen && patch.status !== 'done') {
      throw new StripbayError('invalid', 'leavePrsOpen goes with status done');
    }
    const { approve, leavePrsOpen } = patch;
    if (patch.status) changeStatus(store, ticket, patch.status, caller, at, { approve, leavePrsOpen });
    return getTicket(store, ticket.id);
  });
}

export function setStatus(store: Store, ref: string, status: TicketStatus, caller: Caller, note = ''): Ticket {
  return writeTx(store, () => {
    const at = nowIso();
    const ticket = getTicket(store, ref);
    recordAgent(store, ticket.id, caller, at); // before the status change, which ends the claim
    changeStatus(store, ticket, status, caller, at, { note });
    return getTicket(store, ticket.id);
  });
}

// Deleted by the owner, the ticket leaves what it was called behind (deleted-tickets.ts).
export function deleteTicket(store: Store, ref: string, caller: Caller): void {
  const ticket = getTicket(store, ref);
  writeTx(store, () => {
    if (caller.author === 'user') rememberDeleted(store, ticket, nowIso());
    store.db.query('DELETE FROM tickets WHERE id = ?').run(ticket.id); // events, artifacts, sessions, PR links cascade
    dropOrphanPrs(store);
  });
  removeTicketArtifacts(store, ticket.id);
}

// Applies the status rules: closedAt follows done/dropped, an agent moving the ticket to doing claims it,
// leaving doing ends the claim, any change ends its wait on someone else (waiting.ts), the owner's changes decide
// on the approval of the ticket's pull requests, dropping the ticket ends its requests, leaving todo ends its
// schedule, a ticket closed as done is due its conclusion (conclusions.ts), and every change is journaled. Runs inside the caller's transaction.
// Does nothing when the status is unchanged.
export function changeStatus(
  store: Store,
  ticket: Ticket,
  status: TicketStatus,
  caller: Caller,
  at: string,
  { note = '', approve = false, leavePrsOpen = false, holder = callerSessionId(caller) }: StatusExtras = {},
): void {
  if (ticket.status === status) return;
  const closedAt = CLOSED_STATUSES.has(status) ? (ticket.closedAt ?? at) : null;
  const claimedBy = status === 'doing' ? holder : null;
  store.db
    .query(
      'UPDATE tickets SET status = ?, closed_at = ?, claimed_session = ?, waiting = NULL, waiting_since = NULL WHERE id = ?',
    )
    .run(status, closedAt, claimedBy, ticket.id);
  const byOwner = caller.author === 'user';
  const approves = (status === 'done' && !leavePrsOpen) || approve;
  if (byOwner) decideApproval(store, ticket, approves, at);
  if (status === 'dropped') endRequests(store, ticket.id, caller, at);
  const prsLeftOpen = byOwner && leavePrsOpen && ticketPrs(store, ticket.id).some(isUnmerged);
  const change = { from: ticket.status, to: status, approved: approve && byOwner, prsLeftOpen };
  insertEvent(store, ticket.id, { kind: 'system', title: statusChangeTitle(change), body: note }, caller, at);
  if (status !== 'todo') dropSchedule(store, ticket.id, caller, at);
  if (status === 'done') expectConclusion(store, ticket.id);
}

// `note`: why, from `stripbay status --note`. `approve`, to doing: the owner approves the work, and its agent
// follows up on his comment. `leavePrsOpen`, to done: the owner closes the ticket without approving its pull
// requests. `holder`, to doing: the session it is in doing for, when not the caller's own (a session waking the
// agent of another ticket).
export interface StatusExtras {
  note?: string;
  approve?: boolean;
  leavePrsOpen?: boolean;
  holder?: string | null;
}

// SQL expression ranking a priority column, most urgent first. Built from PRIORITIES so the order lives in one place.
export function priorityRankSql(column: string): string {
  return `CASE ${column} ${PRIORITIES.map((priority, rank) => `WHEN '${priority}' THEN ${rank}`).join(' ')} END`;
}

function ticketByFormerId(store: Store, prefix: string, seq: number): TicketRow | null {
  return store.db
    .query<TicketRow, [string, number]>(
      'SELECT t.* FROM tickets t JOIN former_prefixes f ON f.app = t.app WHERE f.prefix = ? AND t.seq = ?',
    )
    .get(prefix, seq);
}

interface TicketRow {
  id: string;
  app: string;
  seq: number;
  type: TicketType;
  status: TicketStatus;
  priority: Priority;
  title: string;
  body: string;
  tags: string;
  branch: string | null;
  slug: string | null;
  pending_rewrite: string | null;
  pending_agent: string | null;
  start_at: string | null;
  waiting: string | null;
  waiting_since: string | null;
  created_by: Author;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

interface SummaryRow extends TicketRow {
  event_count: number;
  artifact_count: number;
  open_requests: number;
  last_kind: EventKind | null;
  last_title: string | null;
  last_at: string | null;
}

export function allocateSeq(store: Store, appKey: string): number {
  const row = store.db
    .query<{ seq: number }, [string]>(
      'UPDATE apps SET next_seq = next_seq + 1 WHERE key = ? RETURNING next_seq - 1 AS seq',
    )
    .get(appKey);
  if (!row) throw new StripbayError('not_found', `Unknown app "${appKey}"`);
  return row.seq;
}

function applyPatch(ticket: Ticket, patch: TicketPatch, app: App): Ticket {
  return {
    ...ticket,
    title: patch.title === undefined ? ticket.title : requireText(patch.title, 'Title'),
    body: patch.body ?? ticket.body,
    type: patch.type ?? ticket.type,
    priority: patch.priority ?? ticket.priority,
    tags: patch.tags === undefined ? ticket.tags : allowedTags(app, patch.tags),
    branch: patch.branch === undefined ? ticket.branch : patch.branch?.trim() || null,
  };
}

// The tags given in the app's order, when the app has them all: an agent never makes one up.
function allowedTags(app: App, values: string[]): string[] {
  const names = tagNames(values);
  const allowed = app.tags.map((tag) => tag.name);
  const unknown = names.filter((name) => !allowed.includes(name));
  if (!unknown.length) return inAppOrder(names, app.tags);
  const which = unknown.map((name) => `"${name}"`).join(', ');
  const valid = allowed.length ? `its tags: ${allowed.join(', ')}` : 'it has none yet, the owner sets them';
  throw new StripbayError(
    'invalid',
    `Unknown ${unknown.length > 1 ? 'tags' : 'tag'} ${which} for ${app.key}, ${valid}`,
  );
}

function sameTags(before: string[], after: string[]): boolean {
  return before.length === after.length && before.every((tag, index) => tag === after[index]);
}

function filterSql(filter: TicketFilter): { where: string; params: SQLQueryBindings[] } {
  const conditions: string[] = [];
  const params: SQLQueryBindings[] = [];
  const add = (sql: string, ...values: SQLQueryBindings[]) => {
    conditions.push(sql);
    params.push(...values);
  };
  if (filter.app) add('t.app = ?', filter.app);
  if (filter.statuses?.length) add('t.status IN (SELECT value FROM json_each(?))', JSON.stringify(filter.statuses));
  else if (filter.openOnly) add(`t.status NOT IN ('done', 'dropped')`);
  if (filter.type) add('t.type = ?', filter.type);
  if (filter.tag) add('EXISTS (SELECT 1 FROM json_each(t.tags) WHERE value = ?)', filter.tag.trim().toLowerCase());
  if (filter.mergeBlocked) add(MERGE_BLOCKED_SQL);
  if (filter.requesting) add(`EXISTS (SELECT 1 FROM events r WHERE r.ticket_id = t.id AND ${openRequestSql('r')})`);
  if (filter.closedSince) add('t.closed_at >= ?', filter.closedSince);
  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

function matchesSearch(row: TicketRow, search: string): boolean {
  const needle = foldText(search.trim());
  return [row.id, row.title, row.body].some((text) => foldText(text).includes(needle));
}

function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function toTicket(row: TicketRow): Ticket {
  const pendingAgent = parsePendingAgent(row.pending_agent);
  return {
    id: row.id,
    app: row.app,
    seq: row.seq,
    type: row.type,
    status: row.status,
    priority: row.priority,
    title: row.title,
    body: row.body,
    tags: parseStringList(row.tags),
    branch: row.branch,
    slug: row.slug,
    pendingAgent,
    startAt: pendingAgent ? row.start_at : null,
    waiting: row.waiting !== null && row.waiting_since ? { reason: row.waiting, since: row.waiting_since } : null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at,
  };
}

function toSummary(row: SummaryRow, sessions: TicketSession[], prs: PullRequest[]): TicketSummary {
  const lastEvent =
    row.last_kind && row.last_title !== null && row.last_at
      ? { kind: row.last_kind, title: row.last_title, createdAt: row.last_at }
      : null;
  return {
    ...toTicket(row),
    eventCount: row.event_count,
    artifactCount: row.artifact_count,
    lastEvent,
    openRequests: row.open_requests,
    sessions,
    prs,
    rewriting: row.pending_rewrite !== null,
  };
}

// The owner approves the pull requests linked to the ticket by setting it done, or by sending it back to its agent
// to follow up, and withdraws them by any other status change. So with the branch it delivered where there is no
// GitHub. An agent's changes leave his approval as it is: an agent following up on an approved ticket does not stop
// its merge. In an app merged by hand, nothing is approved: no order to merge is kept for the day the app changes
// mode.
function decideApproval(store: Store, ticket: Ticket, approves: boolean, at: string): void {
  const approved = approves && !getApp(store, ticket.app).manualMerge;
  setPrApproval(store, ticket.id, approved ? at : null);
  setLocalApproval(store, ticket.id, approved ? at : null);
}
