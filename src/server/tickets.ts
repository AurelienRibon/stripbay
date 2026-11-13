import type { BunRequest } from 'bun';
import { getApp } from '../core/apps';
import { USER } from '../core/context';
import { addEntry } from '../core/journal';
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
import { parseNewEntry, parseNewTicketRequest, parseTicketPatch } from './input';
import { rewriteInBackground } from './rewrite';

type TicketRequest = BunRequest<'/api/tickets/:id'>;

// Writes from the UI are always authored by the user.
export function ticketRoutes(ctx: ServerContext) {
  const { store } = ctx;
  return {
    '/api/tickets': {
      GET: guarded(ctx, (req) =>
        json(listTickets(store, ticketFilter(ctx, new URL(req.url)), ctx.live(), ctx.rewriting)),
      ),
      // ?rewrite=1: the title is a line typed in a hurry, a model turns it into a title and a description,
      // and picks the type and the priority the request leaves out.
      POST: guarded(ctx, async (req) => {
        const { ticket: input, attachments } = await parseNewTicketRequest(req);
        const ticket = createTicket(store, input, USER, attachments);
        if (new URL(req.url).searchParams.get('rewrite') === '1') {
          rewriteInBackground(ctx, ticket, { type: input.type === undefined, priority: input.priority === undefined });
        }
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
    '/api/tickets/:id/events': {
      POST: guarded(ctx, async (req: BunRequest<'/api/tickets/:id/events'>) =>
        json(addEntry(store, req.params.id, await parseNewEntry(req), USER), 201),
      ),
    },
  };
}

// The owner just approved the ticket: its pull requests are merged now, not at the next sync.
function mergeInBackground(ctx: ServerContext, ticketId: string): void {
  ctx.prs
    ?.refreshTicket(ticketId)
    .catch((error: unknown) => console.error(`Could not sync the pull requests of ${ticketId}:`, error));
}

// The owner dropped the ticket: the pull requests it alone needed are closed, its branches kept.
function closeInBackground(ctx: ServerContext, ticketId: string): void {
  ctx.prs
    ?.closeTicket(ticketId)
    .catch((error: unknown) => console.error(`Could not close the pull requests of ${ticketId}:`, error));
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
