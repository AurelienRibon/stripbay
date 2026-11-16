import type { BunRequest } from 'bun';
import { getApp } from '../core/apps';
import { USER } from '../core/context';
import { failureDetail, recordJournal } from '../core/docket-journal';
import { DocketError } from '../core/errors';
import { addEntry } from '../core/journal';
import { moveTicket } from '../core/move';
import {
  createTicket,
  deleteTicket,
  getTicketDetail,
  listTickets,
  updateTicket,
  type TicketFilter,
} from '../core/tickets';
import { TICKET_STATUSES, TICKET_TYPES } from '../core/types';
import { parseEnum } from '../core/validate';
import { guarded, json, type ServerContext } from './http';
import { parseNewEntry, parseNewTicketRequest, parseTicketMove, parseTicketPatch } from './input';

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
        if (input.agent && !ctx.launcher) throw new DocketError('invalid', 'This server launches no agent');
        const ticket = createTicket(store, input, USER, attachments);
        return json(getTicketDetail(store, ticket.id, ctx.live()), 201);
      }),
    },
    '/api/tickets/:id': {
      GET: guarded(ctx, (req: TicketRequest) => json(getTicketDetail(store, req.params.id, ctx.live()))),
      PATCH: guarded(ctx, async (req: TicketRequest) => {
        const patch = parseTicketPatch(await req.json());
        const ticket = updateTicket(store, req.params.id, patch, USER);
        if (patch.status === 'done') mergeInBackground(ctx, ticket.id);
        if (patch.status === 'dropped') closeInBackground(ctx, ticket.id);
        return json(getTicketDetail(store, ticket.id, ctx.live()));
      }),
      DELETE: guarded(ctx, (req: TicketRequest) => {
        deleteTicket(store, req.params.id);
        return json({ ok: true });
      }),
    },
    // A ticket created in the wrong app goes to the right one, under a new id: the UI follows it there.
    '/api/tickets/:id/move': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/move'>) => {
        const { app } = parseTicketMove(await req.json());
        const ticket = moveTicket(store, req.params.id, app, USER);
        return json(getTicketDetail(store, ticket.id, ctx.live()));
      }),
    },
    '/api/tickets/:id/events': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/events'>) =>
        json(addEntry(store, req.params.id, await parseNewEntry(req), USER), 201),
      ),
    },
  };
}

// The owner just approved the ticket: its pull requests are merged now, not at the next sync.
function mergeInBackground(ctx: ServerContext, ticketId: string): void {
  ctx.prs?.refreshTicket(ticketId).catch(journalFailure(ctx, ticketId, `Pull requests of ${ticketId} not synced`));
}

// The owner dropped the ticket: the pull requests it alone needed are closed, its branches kept.
function closeInBackground(ctx: ServerContext, ticketId: string): void {
  ctx.prs?.closeTicket(ticketId).catch(journalFailure(ctx, ticketId, `Pull requests of ${ticketId} not closed`));
}

function journalFailure(ctx: ServerContext, ticketId: string, title: string): (error: unknown) => void {
  return (error) =>
    recordJournal(ctx.store, { source: 'prs', kind: 'problem', title, detail: failureDetail(error), ticketId });
}

// ?app=&status=a,b&type=&tag=&q=&open=1&merge=blocked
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
  };
}
