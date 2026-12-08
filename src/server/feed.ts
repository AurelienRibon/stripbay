import { listAgents } from '../core/agents';
import { getApp } from '../core/apps';
import { listActivity, listOwnerMoves } from '../core/events';
import { listLiveSessions } from '../core/sessions';
import { guarded, json, type ServerContext } from './http';

const HEARTBEAT_MS = 20_000;

export function feedRoutes(ctx: ServerContext) {
  return {
    '/api/activity': {
      GET: guarded(ctx, (req) => {
        const params = new URL(req.url).searchParams;
        const app = params.get('app');
        const limit = Math.min(Math.max(Number(params.get('limit')) || 50, 1), 500);
        return json(listActivity(ctx.store, { limit, app: app ? getApp(ctx.store, app).key : undefined }));
      }),
    },
    // What the owner did last, for the chat to remind him: "which ticket did I just approve?"
    '/api/moves': {
      GET: guarded(ctx, (req) => {
        const limit = Math.min(Math.max(Number(new URL(req.url).searchParams.get('limit')) || 3, 1), 50);
        return json(listOwnerMoves(ctx.store, limit));
      }),
    },
    '/api/live-sessions': { GET: guarded(ctx, () => json(listLiveSessions(ctx.store, ctx.live()))) },
    '/api/agents': { GET: guarded(ctx, () => json(listAgents(ctx.store, ctx.live()))) },
    '/api/stream': {
      GET: guarded(ctx, (req, server) => {
        server.timeout(req, 0);
        return changeStream(ctx, req);
      }),
    },
  };
}

// Server-sent events: `event: change` whenever the database changes, plus a heartbeat comment.
// `event: version` names the build of the UI in service, at first and whenever it changes: a page
// built from another one offers to reload.
function changeStream(ctx: ServerContext, req: Request): Response {
  const encoder = new TextEncoder();
  let close = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          close();
        }
      };
      let sentVersion: string | null = null;
      const sendVersion = () => {
        const version = ctx.web.version();
        if (version !== sentVersion) send(`event: version\ndata: ${version}\n\n`);
        sentVersion = version;
      };
      const unsubscribe = ctx.changes.subscribe(() => {
        sendVersion();
        send('event: change\ndata: {}\n\n');
      });
      const heartbeat = setInterval(() => send(': ping\n\n'), HEARTBEAT_MS);
      close = () => {
        unsubscribe();
        clearInterval(heartbeat);
      };
      req.signal.addEventListener('abort', close);
      send('retry: 2000\n\n');
      sendVersion();
    },
    cancel: () => close(),
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  });
}
