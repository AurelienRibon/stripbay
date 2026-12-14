import { existsSync, realpathSync } from 'node:fs';
import { DEFAULT_PORT, movedPort, setHomePort } from '../core/config';
import { databaseFile, openStore } from '../core/db';
import { StripbayError } from '../core/errors';
import { recordJournal } from '../core/stripbay-journal';
import { loopbackAddresses } from './loopback';

// Which port a server listens on, and what happens when another program has it.
//
//   a port asked for (--port, $STRIPBAY_PORT) ──▶ that one, refused when another program listens on it
//   none asked ──▶ the server of the home runs ──▶ the port it is on
//                  └─ else ──▶ the first of Stripbay's ports no other program listens on: 7878 whenever it can
//
// The port of a start says nothing of the next one: the pages keep nothing per port. A server off 7878 writes its
// port in the home, where the CLI and the app find it.
//
// Another program takes a port by listening on it on any address, the wildcard *:7878 too, which the server could bind
// beside it: the port stays that program's. The server holds both loopback addresses once started (./loopback.ts).

// 7878, then the ports a server takes when it is not free. 7879 is left to the demo, 7900 and above to the previews.
export const STRIPBAY_PORTS: Ports = [DEFAULT_PORT, ...Array.from({ length: 20 }, (_, index) => 7880 + index)];

export type Ports = [usual: number, ...spare: number[]];

export interface Listener {
  pid: number;
  command: string;
}

// What a port is to a home: free, held by the server of the home, or taken by another program. That program is null
// when this user cannot see it (another user's, the system's).
export type PortUse = { state: 'free' } | { state: 'own' } | { state: 'taken'; by: Listener | null };

// The port to start the server of a home on, or to find it on when it runs. Leaving the usual port for another is
// journaled, once per port.
export async function portToServe(home: string, asked: number | null, ports: Ports = STRIPBAY_PORTS): Promise<number> {
  if (asked !== null) return checkedPort(home, asked);
  const last = movedPort(home);
  if (last !== null && (await portUse(home, last)).state === 'own') return last;
  let holder: Listener | null = null; // of the usual port
  for (const port of ports) {
    const use = await portUse(home, port);
    if (use.state === 'taken') {
      if (port === ports[0]) holder = use.by;
      continue;
    }
    setHomePort(home, port === ports[0] ? DEFAULT_PORT : port);
    if (port !== ports[0] && port !== last) journalMove(home, { from: ports[0], holder, to: port });
    return port;
  }
  throw new StripbayError('conflict', `Other programs use every port of Stripbay, ${ports[0]} to ${ports.at(-1)}`);
}

export async function portUse(home: string, port: number): Promise<PortUse> {
  const listeners = await listenersOn(port);
  for (const listener of listeners) {
    if (await servesHome(listener.pid, home)) return { state: 'own' };
  }
  const [other] = listeners;
  if (other) return { state: 'taken', by: other };
  return canListen(port) ? { state: 'free' } : { state: 'taken', by: null };
}

// A program as the owner finds it in Activity Monitor.
export function programName(program: Listener | null): string {
  return program ? `${program.command} (pid ${program.pid})` : 'another program';
}

const LSOF_TIMEOUT_MS = 5000;

async function checkedPort(home: string, port: number): Promise<number> {
  const use = await portUse(home, port);
  if (use.state !== 'taken') return port;
  throw new StripbayError('conflict', `Port ${port} is used by ${programName(use.by)}: Stripbay cannot serve on it`);
}

interface Move {
  from: number;
  holder: Listener | null; // who has the port the server leaves
  to: number;
}

// The journal never stops a server from starting: a line it cannot write is lost.
function journalMove(home: string, move: Move): void {
  const title = `Port ${move.from} is used by ${programName(move.holder)}: Stripbay serves on port ${move.to}`;
  console.error(title);
  try {
    const store = openStore(home);
    recordJournal(store, { source: 'server', kind: 'problem', title });
    store.db.close();
  } catch (error) {
    console.error('Not journaled:', error);
  }
}

// The programs of this user that listen on the port, on any address.
export async function listenersOn(port: number): Promise<Listener[]> {
  const listeners: Listener[] = [];
  for (const line of await lsof(['+c', '0', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpc'])) {
    if (line.startsWith('p')) listeners.push({ pid: Number(line.slice(1)), command: '' });
    const last = listeners.at(-1);
    if (line.startsWith('c') && last) last.command = line.slice(1);
  }
  return listeners;
}

// The server of a home is the program that keeps its database open while it listens: it tells it from the server of
// another home, and from a server too busy to answer.
export async function servesHome(pid: number, home: string): Promise<boolean> {
  const database = databaseFile(home);
  if (!existsSync(database)) return false;
  const open = await lsof(['-a', '-p', String(pid), '-Fn']);
  return open.includes(`n${realpathSync(database)}`);
}

// Bound by a program lsof does not show, on one of the addresses the server listens on.
function canListen(port: number): boolean {
  return loopbackAddresses().every((hostname) => {
    try {
      Bun.listen({ hostname, port, socket: { data() {} } }).stop(true);
      return true;
    } catch {
      return false;
    }
  });
}

// The lines lsof prints, in its format for programs (-F). None when it finds nothing, or does not run.
async function lsof(args: string[]): Promise<string[]> {
  try {
    const binary = Bun.which('lsof') ?? '/usr/sbin/lsof';
    const child = Bun.spawn([binary, '-nP', ...args], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'ignore',
      timeout: LSOF_TIMEOUT_MS,
    });
    return (await new Response(child.stdout).text()).split('\n');
  } catch {
    return [];
  }
}
