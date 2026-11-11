import { getApp } from '../core/apps';
import { listActivity } from '../core/events';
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
    '/api/live-sessions': { GET: guarded(ctx, () => json(listLiveSessions(ctx.store, ctx.live()))) },
    '/api/stream': {
      GET: guarded(ctx, (req, server) => {
        server.timeout(req, 0);
        return changeStream(ctx, req);
      }),
    },
  };
}

// Server-sent events: `event: change` whenever the database changes, plus a heartbeat comment.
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
      const unsubscribe = ctx.changes.subscribe(() => send('event: change\ndata: {}\n\n'));
      const heartbeat = setInterval(() => send(': ping\n\n'), HEARTBEAT_MS);
      close = () => {
        unsubscribe();
        clearInterval(heartbeat);
      };
      req.signal.addEventListener('abort', close);
      send('retry: 2000\n\n');
    },
    cancel: () => close(),
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  });
}
