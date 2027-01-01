import type { BunRequest, Server } from 'bun';
import type { AsideAnswerer } from '../core/asides';
import type { BranchNamer } from '../core/branch-name';
import type { Concluder } from '../core/conclude';
import type { Store } from '../core/db';
import { recordJournal } from '../core/stripbay-journal';
import { StripbayError, JournaledError, type ErrorKind } from '../core/errors';
import type { CallExplainer } from '../core/explain';
import type { Finder } from '../core/finder';
import type { AgentLauncher } from '../core/launch';
import type { LiveMap } from '../core/live';
import type { PrHost } from '../core/pr-sync';
import type { TicketRewriter } from '../core/rewrite';
import type { TerminalHost } from '../core/terminal';
import type { Transcriber } from '../core/voice';
import type { SetupWatch } from './app-setup';
import type { WebUi } from './web-ui';
import type { ChangeHub } from './changes';
import type { ChatDesk } from './chat';
import type { ClaudeLoginWatch } from './claude-login';
import type { DoctorWatch } from './doctor';
import type { LoopBoard } from './loops';
import type { Updater } from '../update/updater';
import type { ReleaseWatch } from './new-version';
import type { LocalMerges } from './local-merges';
import type { PrSync } from './prs';
import type { UsageWatch } from './usage';

export interface ServerContext {
  store: Store;
  live: () => LiveMap; // cached view of the running Claude Code sessions
  readLive: () => LiveMap; // the same read again now: a session that just started is in it
  changes: ChangeHub;
  rewriter: TicketRewriter | null; // null leaves new tickets as written
  rewriting: Set<string>; // ids of the tickets the rewriter is working on, not to start them twice
  explainer: CallExplainer | null; // null leaves the calls auto mode refused as Stripbay requested them
  explaining: Set<number>; // ids of the requests the explainer is working on, not to start them twice
  concluder: Concluder | null; // null writes no conclusion of a closed ticket
  concluding: Set<string>; // ids of the tickets whose conclusion is being written, not to write it twice
  asides: AsideAnswerer | null; // null answers no side question
  asking: Set<number>; // ids of the side questions being answered, not to answer them twice
  copies: Set<string>; // ids of the copies of sessions answering them: no running session a page lists
  prs: PrSync | null; // null leaves pull requests as last read, and merges none
  prHost: PrHost | null; // null reads no pull request for the tooltip of its link
  localMerges: LocalMerges; // the branches merged on this machine, where there is no GitHub
  launcher: AgentLauncher | null; // null launches no agent
  setups: SetupWatch | null; // null knows nothing of what an app has left before an agent can start
  launching: Set<string>; // ids of the tickets an agent is being launched on: a second launch would start another one
  namer: BranchNamer | null; // null names the branches of tickets without a slug after their title
  resuming: Set<string>; // ids of the sessions being resumed: a second resume would start a copy
  updater: Updater | null; // null leaves the server on the code it started with
  sparkle: boolean; // its Stripbay.app updates itself with Sparkle
  releases: ReleaseWatch | null; // null announces no new version of Stripbay.app
  transcriber: Transcriber | null; // null turns no dictation into text
  terminals: TerminalHost | null; // null opens no terminal
  finder: Finder | null; // null shows no file in the Finder
  claudeLogin: ClaudeLoginWatch | null; // null does not know whether Claude Code is logged in, and stops nothing
  usage: UsageWatch | null; // null reads no usage of the owner's Claude plan
  doctor: DoctorWatch | null; // null checks nothing of the machine
  chat: ChatDesk | null; // null runs no agent to chat with
  loops: LoopBoard; // the work the server repeats on its own, and when it last ran
  web: WebUi;
}

export type StripbayServer = Server<undefined>;

export type RouteHandler<P extends string> = (
  req: BunRequest<P>,
  server: StripbayServer,
) => Response | Promise<Response>;

const MUTATIONS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const STATUS_BY_KIND: Record<ErrorKind, number> = { invalid: 400, not_found: 404, conflict: 409, failed: 502 };

// Wraps every route: local-only checks first, errors become `{ error }` JSON, and successful writes
// notify the stream (the server's own commits do not change its data_version). A POST that changes nothing
// takes `{ writes: false }`: no page has to reload after it.
export function guarded<P extends string>(
  ctx: ServerContext,
  handler: RouteHandler<P>,
  { writes = true } = {},
): RouteHandler<P> {
  return async (req, server) => {
    const rejection = rejectForeign(req, server.port);
    if (rejection) return rejection;
    try {
      const response = await handler(req, server);
      if (writes && MUTATIONS.has(req.method) && response.ok) ctx.changes.notify();
      return response;
    } catch (error) {
      return isExpected(error) ? errorResponse(error) : internalError(ctx, req, error);
    }
  };
}

// Browsers let any site reach localhost: only accept our own Host (no DNS rebinding) and, for writes,
// no foreign Origin (no cross-site requests).
export function rejectForeign(req: Request, port: number | undefined): Response | null {
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`];
  if (!hosts.includes(req.headers.get('host') ?? '')) return json({ error: 'Forbidden host' }, 403);
  const origin = req.headers.get('origin');
  if (MUTATIONS.has(req.method) && origin !== null && !hosts.some((host) => origin === `http://${host}`)) {
    return json({ error: 'Forbidden origin' }, 403);
  }
  return null;
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

// The id of a row, from its place in a route.
export function numericId(value: string): number {
  if (!/^\d+$/.test(value)) throw new StripbayError('invalid', `"${value}" is not an id`);
  return Number(value);
}

// `journal: <entry id>` names the entry of Stripbay's journal that tells the rest of the failure.
export function errorResponse(error: unknown): Response {
  if (error instanceof JournaledError)
    return json({ error: error.message, journal: error.entryId }, STATUS_BY_KIND.failed);
  if (error instanceof StripbayError) return json({ error: error.message }, STATUS_BY_KIND[error.kind]);
  if (error instanceof SyntaxError) return json({ error: `Invalid JSON: ${error.message}` }, 400);
  console.error(error);
  return json({ error: 'Internal error, see the server log' }, 500);
}

// A failure no handler expected is journaled with its stack: the caller only learns it happened.
function internalError(ctx: ServerContext, req: Request, error: unknown): Response {
  const title = `Internal error on ${req.method} ${new URL(req.url).pathname}`;
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  const entryId = recordJournal(ctx.store, { source: 'server', kind: 'problem', title, detail });
  return json({ error: 'Internal error', journal: entryId }, 500);
}

function isExpected(error: unknown): boolean {
  return error instanceof StripbayError || error instanceof SyntaxError;
}
