import type { BunRequest } from 'bun';
import { listAgents } from '../core/agents';
import { getApp } from '../core/apps';
import { listActivity } from '../core/events';
import { listOwnerMoves } from '../core/owner-moves';
import { listLiveSessions } from '../core/sessions';
import { guarded, json, type ServerContext } from './http';

type AppMovesRequest = BunRequest<'/api/apps/:key/moves'>;

const HEARTBEAT_MS = 20_000;
const MOVES_LISTED = 40; // gestures: more than the page of an app shows without scrolling far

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
    // What the owner last did on the tickets of an app, for its page to remind him.
    '/api/apps/:key/moves': {
      GET: guarded(ctx, (req: AppMovesRequest) =>
        json(listOwnerMoves(ctx.store, getApp(ctx.store, req.params.key).key, MOVES_LISTED)),
      ),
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
