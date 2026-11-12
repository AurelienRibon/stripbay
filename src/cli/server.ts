import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { join } from 'node:path';
import { getApp } from '../core/apps';
import { docketPort } from '../core/config';
import { openStore, type Store } from '../core/db';
import { DocketError } from '../core/errors';
import { getTicket } from '../core/tickets';
import { ghHost } from '../github/gh';
import { claudeRewriter } from '../llm/rewriter';
import { startServer } from '../server/main';
import { expectPositionals, parseCommand } from './args';
import { uiUrl } from './format';

export const SERVER_MAIN = join(import.meta.dir, '../server/main.ts');
export const ROOT = join(import.meta.dir, '../..');
const STARTUP_TIMEOUT_MS = 5000;

// docket serve [--port <n>]
export function serve(args: string[]): string {
  const { values, positionals } = parseCommand(args, { port: { type: 'string' } });
  expectPositionals('serve', positionals, 0, 0);
  const port = values.port === undefined ? docketPort() : Number(values.port);
  if (!Number.isInteger(port) || port <= 0) throw new DocketError('invalid', `Invalid port "${values.port}"`);
  const store = openStore();
  const server = startServer({ store, port, rewriter: claudeRewriter(store.home), prHost: ghHost() });
  return `Docket listening on ${server.url}`;
}

// docket open [<id>|<app>]: starts the server in the background when it does not answer.
export async function open(args: string[]): Promise<string> {
  const { positionals } = parseCommand(args, {});
  expectPositionals('open', positionals, 0, 1);
  const store = openStore();
  const url = uiUrl(positionals[0] ? targetPath(store, positionals[0]) : '/');
  if (!(await isUp())) await startInBackground(store);
  Bun.spawn(['open', url], { stdout: 'ignore', stderr: 'ignore' });
  return `Opened ${url}`;
}

// The UI route of a ticket (/t/<id>) or of an app (/a/<key>).
function targetPath(store: Store, target: string): string {
  if (/^[a-z][a-z0-9]*-\d+$/i.test(target)) return `/t/${getTicket(store, target).id}`;
  return `/a/${getApp(store, target).key}`;
}

async function startInBackground(store: Store): Promise<void> {
  const log = openSync(join(store.home, 'server.log'), 'a');
  const child = spawn(process.execPath, [SERVER_MAIN], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', log, log],
    env: { ...process.env, DOCKET_HOME: store.home, DOCKET_PORT: String(docketPort()) },
  });
  child.unref();
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await isUp()) return;
    await Bun.sleep(100);
  }
  throw new DocketError('conflict', `The server did not start, see ${join(store.home, 'server.log')}`);
}

export async function isUp(port: number = docketPort()): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(500) });
    return response.ok;
  } catch {
    return false;
  }
}
