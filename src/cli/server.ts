import { mkdirSync } from 'node:fs';
import { getApp } from '../core/apps';
import { askedPort, stripbayHome, stripbayPort } from '../core/config';
import { openStore, type Store } from '../core/db';
import { StripbayError } from '../core/errors';
import { getTicket } from '../core/tickets';
import { isRecord } from '../core/validate';
import { hostedServer, installedApp } from '../desktop/app';
import { portToServe } from '../server/port';
import { serverLog, spawnServer } from '../server/spawn';
import { expectPositionals, parseCommand } from './args';
import { uiUrl } from './format';

const STARTUP_TIMEOUT_MS = 5000;

// stripbay serve [--port <n>] [--plan|--preflight]
// --plan: how Stripbay.app starts this server and where it logs, as JSON. A package asks its binary at each launch.
// The home is there before the server, for the log and for the port it keeps.
export async function serve(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, {
    port: { type: 'string' },
    plan: { type: 'boolean' },
    preflight: { type: 'boolean' },
  });
  expectPositionals('serve', positionals, 0, 0);
  const asked = values.port === undefined ? askedPort() : Number(values.port);
  if (asked !== null && (!Number.isInteger(asked) || asked <= 0)) {
    throw new StripbayError('invalid', `Invalid port "${values.port}"`);
  }
  if (values.preflight) return preflight();
  const home = stripbayHome();
  mkdirSync(home, { recursive: true });
  const port = await portToServe(home, asked);
  if (values.plan) return JSON.stringify(hostedServer(home, port));
  // The server's modules load here only: the app asks for the plan at each launch.
  const { startStripbay } = await import('../server/main');
  const server = await startStripbay(openStore(), port);
  return `Stripbay listening on ${server.url}`;
}

// The dry run of an update to a new Stripbay.app, before the server in service stops: its binary loads the server
// and brings the database to its schema.
async function preflight(): Promise<string> {
  await import('../server/main');
  openStore().db.close();
  return '';
}

// stripbay open [<id>|<app>]: in the window of Stripbay.app once the server has built it, in the browser before or
// without it. Starts the server in the background when it does not answer.
export async function open(args: string[]): Promise<string> {
  const { positionals } = parseCommand(args, {});
  expectPositionals('open', positionals, 0, 1);
  const store = openStore();
  const path = positionals[0] ? targetPath(store, positionals[0]) : '/';
  if (!(await isUp())) await startInBackground(store);
  const url = uiUrl(path); // on the port the server took
  const app = installedApp(store.home);
  Bun.spawn(app ? ['open', '-a', app, url] : ['open', url], { stdout: 'ignore', stderr: 'ignore' });
  return `Opened ${url}${app ? ' in Stripbay.app' : ''}`;
}

// The UI route of a ticket (/t/<id>) or of an app (/a/<key>).
function targetPath(store: Store, target: string): string {
  if (/^[a-z][a-z0-9]*-\d+$/i.test(target)) return `/t/${getTicket(store, target).id}`;
  return `/a/${getApp(store, target).key}`;
}

async function startInBackground(store: Store): Promise<void> {
  spawnServer(store.home, await portToServe(store.home, askedPort()));
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await isUp()) return;
    await Bun.sleep(100);
  }
  throw new StripbayError('conflict', `The server did not start, see ${serverLog(store.home)}`);
}

export async function isUp(port: number = stripbayPort()): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(500) });
    return response.ok && isStripbay(await response.json());
  } catch {
    return false;
  }
}

// Another program on the port may answer any path.
function isStripbay(health: unknown): boolean {
  return isRecord(health) && health.ok === true && typeof health.pid === 'number';
}
