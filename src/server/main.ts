import { join } from 'node:path';
import { scheduleBackups } from '../core/backup';
import { docketPort } from '../core/config';
import { openStore, type Store } from '../core/db';
import { readLiveSessions, type LiveMap } from '../core/live';
import type { PrHost } from '../core/pr-sync';
import type { TicketRewriter } from '../core/rewrite';
import { ghHost } from '../github/gh';
import { claudeRewriter } from '../llm/rewriter';
import { appRoutes } from './apps';
import { watchChanges } from './changes';
import { feedRoutes } from './feed';
import { artifactRoutes, serveStatic } from './files';
import { errorResponse, type ServerContext } from './http';
import { prRoutes, startPrSync } from './prs';
import { ticketRoutes } from './tickets';

export interface ServerOptions {
  store: Store;
  port: number; // 0 picks a free port
  webDist?: string;
  rewriter?: TicketRewriter | null; // rewrites quick add tickets, off when absent
  prHost?: PrHost | null; // reads and merges pull requests, off when absent
}

export interface RunningServer {
  port: number;
  url: string;
  stop(): Promise<void>;
}

const WEB_DIST = join(import.meta.dir, '../../web/dist');
const LIVE_CACHE_MS = 2000;

export function startServer(options: ServerOptions): RunningServer {
  const changes = watchChanges(options.store.db);
  const ctx: ServerContext = {
    store: options.store,
    live: cachedLiveSessions(LIVE_CACHE_MS),
    changes,
    webDist: options.webDist ?? WEB_DIST,
    rewriter: options.rewriter ?? null,
    prs: options.prHost ? startPrSync(options.store, options.prHost, changes) : null,
  };
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: options.port,
    development: false,
    routes: {
      ...appRoutes(ctx),
      ...ticketRoutes(ctx),
      ...prRoutes(ctx),
      ...feedRoutes(ctx),
      ...artifactRoutes(ctx),
    },
    fetch: (req, srv) => serveStatic(ctx, req, srv),
    error: errorResponse, // anything a handler did not catch: a JSON message, never a stack or a path
  });
  const stopBackups = scheduleBackups(options.store);
  const port = server.port ?? options.port;
  return {
    port,
    url: `http://localhost:${port}`,
    async stop() {
      stopBackups();
      ctx.prs?.stop();
      ctx.changes.stop();
      await server.stop(true);
    },
  };
}

function cachedLiveSessions(maxAgeMs: number): () => LiveMap {
  let cached: { at: number; live: LiveMap } | null = null;
  return () => {
    if (!cached || Date.now() - cached.at > maxAgeMs) cached = { at: Date.now(), live: readLiveSessions() };
    return cached.live;
  };
}

if (import.meta.main) {
  const store = openStore();
  const server = startServer({
    store,
    port: docketPort(),
    rewriter: claudeRewriter(store.home),
    prHost: ghHost(),
  });
  console.log(`Docket listening on ${server.url}`);
}
