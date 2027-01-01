import type { BunRequest } from 'bun';
import { getApp } from '../core/apps';
import { USER } from '../core/context';
import { writeTx, type Store } from '../core/db';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import { StripbayError } from '../core/errors';
import { parseEventRef } from '../core/event-refs';
import { getEvent } from '../core/events';
import { addEntry, type NewEntry } from '../core/journal';
import { moveTicket } from '../core/move';
import { isOpenRequest } from '../core/request-rules';
import { handleRequest } from '../core/requests';
import {
  createTicket,
  deleteTicket,
  getTicket,
  getTicketDetail,
  listTickets,
  updateTicket,
  type TicketFilter,
} from '../core/tickets';
import {
  REQUEST_VERDICTS,
  TICKET_STATUSES,
  TICKET_TYPES,
  type EventBrief,
  type RequestVerdict,
  type TicketBrief,
  type TicketEvent,
} from '../core/types';
import { parseEnum } from '../core/validate';
import { setWaiting, stopWaiting } from '../core/waiting';
import { removeTicketAgents } from './agents';
import { requireClaudeLogin } from './claude-login';
import { resetTicketWork } from './reset';
import { guarded, json, type ServerContext } from './http';
import { parseNewEntry, parseNewTicketRequest, parseTicketMove, parseTicketPatch, parseWaiting } from './input';

type TicketRequest = BunRequest<'/api/tickets/:id'>;

// Writes from the UI are always authored by the user.
export function ticketRoutes(ctx: ServerContext) {
  const { store } = ctx;
  return {
    '/api/tickets': {
      GET: guarded(ctx, (req) => json(listTickets(store, ticketFilter(ctx, new URL(req.url)), ctx.live()))),
      // A model rewrites the new ticket shortly after, and picks the type and the priority the request leaves out.
      // The agent it may name starts then (launchChosenAgents).
      POST: guarded(ctx, async (req) => {
        const { ticket: input, attachments } = await parseNewTicketRequest(req);
        if (input.agent && !ctx.launcher) throw new StripbayError('invalid', 'This server launches no agent');
        await requireClaudeLogin(ctx);
        const ticket = createTicket(store, input, USER, attachments);
        return json(getTicketDetail(store, ticket.id, ctx.live()), 201);
      }),
    },
    '/api/tickets/:id': {
      GET: guarded(ctx, (req: TicketRequest) => json(getTicketDetail(store, req.params.id, ctx.live()))),
      PATCH: guarded(ctx, async (req: TicketRequest) => {
        const patch = parseTicketPatch(await req.json());
        const ticket = updateTicket(store, req.params.id, patch, USER);
        if ((patch.status === 'done' && !patch.leavePrsOpen) || patch.approve) mergeInBackground(ctx, ticket.id);
        if (patch.status === 'dropped') closeInBackground(ctx, ticket.id);
        return json(getTicketDetail(store, ticket.id, ctx.live()));
      }),
      // ?agents=remove: its agents in the background are stopped and removed first.
      DELETE: guarded(ctx, async (req: TicketRequest) => {
        if (new URL(req.url).searchParams.get('agents') === 'remove') await removeTicketAgents(ctx, req.params.id);
        deleteTicket(store, req.params.id, USER);
        return json({ ok: true });
      }),
    },
    // The owner sets a ticket in review or blocked aside while it waits on someone else, or takes it back.
    '/api/tickets/:id/waiting': {
      PUT: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/waiting'>) => {
        const { id } = setWaiting(store, req.params.id, parseWaiting(await req.json()).reason, USER);
        return json(getTicketDetail(store, id, ctx.live()));
      }),
      DELETE: guarded(ctx, (req: BunRequest<'/api/tickets/:id/waiting'>) => {
        const { id } = stopWaiting(store, req.params.id, USER);
        return json(getTicketDetail(store, id, ctx.live()));
      }),
    },
    '/api/tickets/:id/brief': {
      GET: guarded(ctx, (req: BunRequest<'/api/tickets/:id/brief'>) => json(ticketBrief(store, req.params.id))),
    },
    '/api/events/:id/brief': {
      GET: guarded(ctx, (req: BunRequest<'/api/events/:id/brief'>) => json(eventBrief(store, req.params.id))),
    },
    // A ticket created in the wrong app goes to the right one, under a new id: the UI follows it there.
    '/api/tickets/:id/move': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/move'>) => {
        const { app } = parseTicketMove(await req.json());
        const ticket = moveTicket(store, req.params.id, app, USER);
        return json(getTicketDetail(store, ticket.id, ctx.live()));
      }),
    },
    // The owner starts a ticket over (reset.ts): the UI shows it as new.
    '/api/tickets/:id/reset': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/reset'>) =>
        json(await resetTicketWork(ctx, req.params.id)),
      ),
    },
    // What the owner writes on a ticket is for its agent, which hears it at once or is woken up with it.
    '/api/tickets/:id/events': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/events'>) => {
        const entry = await parseNewEntry(req);
        await requireClaudeLogin(ctx);
        return json(addEntry(store, req.params.id, entry, USER), 201);
      }),
    },
    // The owner answers what an agent requested: he did it, it may go ahead, or not. The body is the comment he
    // leaves with it, as for an entry, its title empty when he has nothing to say on a call auto mode refused.
    // ?verdict=allowed|refused: what he says of that call, when the request is of one.
    '/api/requests/:id/handle': {
      POST: guarded(ctx, async (req: BunRequest<'/api/requests/:id/handle'>) => {
        const verdict = new URL(req.url).searchParams.get('verdict');
        const parsed = verdict === null ? null : parseEnum(verdict, REQUEST_VERDICTS, 'verdict');
        const words = await parseNewEntry(req);
        await requireClaudeLogin(ctx);
        return json(handleAsOwner(store, Number(req.params.id), words, parsed));
      }),
    },
  };
}

// The owner's words are a comment written with the end of the request, in one write and at the same time: the
// claim of the agent tells both at once, as his answer. A request the agent made takes words: without them, it
// cannot tell whether he did it, lets it go ahead, or refuses. A call auto mode refused takes his verdict, words
// or not.
function handleAsOwner(store: Store, requestId: number, words: NewEntry, verdict: RequestVerdict | null): TicketEvent {
  return writeTx(store, () => {
    const request = getEvent(store, requestId);
    const said = words.title.trim() !== '' || (words.attachments ?? []).length > 0;
    if (!said && !request.denied && isOpenRequest(request)) {
      throw new StripbayError(
        'invalid',
        'Tell the agent what you did, or whether it may go ahead: it waits for your words',
      );
    }
    const answer =
      said && isOpenRequest(request) ? addEntry(store, request.ticketId, { ...words, kind: 'comment' }, USER) : null;
    return handleRequest(store, requestId, USER, '', verdict, answer?.createdAt);
  });
}

// The owner just approved the ticket: its pull requests, or its branch where there is no GitHub, are merged now,
// not at the next sync.
function mergeInBackground(ctx: ServerContext, ticketId: string): void {
  ctx.prs?.refreshTicket(ticketId).catch(journalFailure(ctx, ticketId, `Pull requests of ${ticketId} not synced`));
  ctx.localMerges.mergeTicket(ticketId).catch(journalFailure(ctx, ticketId, `Branch of ${ticketId} not merged`));
}

// The owner dropped the ticket: the pull requests it alone needed are closed, its branches kept.
function closeInBackground(ctx: ServerContext, ticketId: string): void {
  ctx.prs?.closeTicket(ticketId).catch(journalFailure(ctx, ticketId, `Pull requests of ${ticketId} not closed`));
}

function journalFailure(ctx: ServerContext, ticketId: string, title: string): (error: unknown) => void {
  return (error) =>
    recordJournal(ctx.store, { source: 'prs', kind: 'problem', title, detail: failureDetail(error), ticketId });
}

// ?app=&status=a,b&type=&tag=&q=&open=1&merge=blocked&requests=open&closed-since=<time>
function ticketFilter(ctx: ServerContext, url: URL): TicketFilter {
  const param = (name: string) => url.searchParams.get(name) || undefined;
  const app = param('app');
  const type = param('type');
  return {
    app: app === undefined ? undefined : getApp(ctx.store, app).key,
    statuses: param('status')
      ?.split(',')
      .map((status) => parseEnum(status, TICKET_STATUSES, 'status')),
    type: type === undefined ? undefined : parseEnum(type, TICKET_TYPES, 'type'),
    tag: param('tag'),
    search: param('q'),
    openOnly: param('open') === '1',
    mergeBlocked: param('merge') === 'blocked',
    requesting: param('requests') === 'open',
    closedSince: instant(param('closed-since')),
  };
}

// A time of the address as the database writes its own, so the two compare as text.
function instant(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (Number.isNaN(Date.parse(value))) throw new StripbayError('invalid', `"${value}" is not a time`);
  return new Date(value).toISOString();
}

function ticketBrief(store: Store, ref: string): TicketBrief {
  const { id, type, status, priority, title } = getTicket(store, ref);
  return { id, type, status, priority, title };
}

function eventBrief(store: Store, ref: string): EventBrief {
  const eventId = parseEventRef(ref);
  if (eventId === null) throw new StripbayError('invalid', `${ref} is not an event id`);
  const { id, ticketId, kind, author, title, createdAt } = getEvent(store, eventId);
  return { id, ticketId, kind, author, title, createdAt };
}
