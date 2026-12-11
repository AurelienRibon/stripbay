import { existsSync, realpathSync } from 'node:fs';
import { DEFAULT_PORT, movedPort, setHomePort } from '../core/config';
import { databaseFile, openStore } from '../core/db';
import { StripbayError } from '../core/errors';
import { recordJournal } from '../core/stripbay-journal';

// Which port a server listens on, and what happens when another program has it.
//
//   a port asked for (--port, $STRIPBAY_PORT) ──▶ that one, refused when another program listens on it
//   none asked ──▶ the port of the home ─┬─ free, or held by the server of the home ──▶ that one
//                                        └─ another program listens on it ──▶ the first of Stripbay's ports that
//                                                                              is not taken, which the home keeps
//
// Another program takes a port by listening on it on any address: one on [::1]:7878 or *:7878 leaves 127.0.0.1:7878
// free to bind, and still answers http://localhost:7878 in the place of Stripbay.

// 7878, then the ports a home moves to. 7879 is left to the demo, 7900 and above to the previews.
export const STRIPBAY_PORTS: Ports = [DEFAULT_PORT, ...Array.from({ length: 20 }, (_, index) => 7880 + index)];

export type Ports = [usual: number, ...spare: number[]];

export interface Listener {
  pid: number;
  command: string;
}

// What a port is to a home: free, held by the server of the home, or taken by another program. That program is null
// when this user cannot see it (another user's, the system's).
export type PortUse = { state: 'free' } | { state: 'own' } | { state: 'taken'; by: Listener | null };

// The port to start the server of a home on, or to find it on when it runs. A home that moves is journaled.
export async function portToServe(home: string, asked: number | null, ports: Ports = STRIPBAY_PORTS): Promise<number> {
  if (asked !== null) return checkedPort(home, asked);
  const current = movedPort(home) ?? ports[0];
  let holder: Listener | null = null;
  for (const port of new Set([current, ...ports])) {
    const use = await portUse(home, port);
    if (use.state === 'taken') {
      if (port === current) holder = use.by;
      continue;
    }
    if (port !== current) moveHome(home, { from: current, holder, to: port });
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
  holder: Listener | null; // who has the port the home leaves
  to: number;
}

// The journal never stops a server from starting: a line it cannot write is lost.
function moveHome(home: string, move: Move): void {
  setHomePort(home, move.to);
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
async function listenersOn(port: number): Promise<Listener[]> {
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
async function servesHome(pid: number, home: string): Promise<boolean> {
  const database = databaseFile(home);
  if (!existsSync(database)) return false;
  const open = await lsof(['-a', '-p', String(pid), '-Fn']);
  return open.includes(`n${realpathSync(database)}`);
}

// Bound by a program lsof does not show.
function canListen(port: number): boolean {
  try {
    Bun.listen({ hostname: '127.0.0.1', port, socket: { data() {} } }).stop(true);
    return true;
  } catch {
    return false;
  }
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
