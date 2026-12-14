import { networkInterfaces } from 'node:os';
import type { StripbayServer } from './http';

// http://localhost resolves to [::1] before 127.0.0.1. A server on 127.0.0.1 alone leaves [::1] of its port to any
// program started after it, which then answers the window of Stripbay.app and the browser in its place. The server
// holds its port on every loopback address of the machine: another program gets EADDRINUSE on [::1], and one on the
// wildcard [::] never sees the traffic of localhost, which goes to the most precise address.

// Starts `serve` on each loopback address, all on the same port: the first address picks it when the port is 0.
// What started is stopped when one fails, and the error thrown. A port picked on 127.0.0.1 may be held on [::1] by
// another program: port 0 picks again.
export function serveOnLoopback(
  port: number,
  serve: (hostname: string, port: number) => StripbayServer,
): StripbayServer[] {
  for (let attempt = 1; ; attempt++) {
    try {
      return serveAll(loopbackAddresses(), port, serve);
    } catch (error) {
      if (port !== 0 || attempt === PICKS) throw error;
    }
  }
}

// The addresses the server listens on, IPv4 first. A machine without IPv6 has no [::1], and localhost there is
// 127.0.0.1 alone.
export function loopbackAddresses(interfaces = networkInterfaces()): string[] {
  const addresses = Object.values(interfaces).flatMap((entries) => entries ?? []);
  return addresses.some((entry) => entry.address === '::1') ? ['127.0.0.1', '::1'] : ['127.0.0.1'];
}

const PICKS = 5;

function serveAll(
  addresses: string[],
  port: number,
  serve: (hostname: string, port: number) => StripbayServer,
): StripbayServer[] {
  const servers: StripbayServer[] = [];
  try {
    for (const hostname of addresses) servers.push(serve(hostname, servers[0]?.port ?? port));
    return servers;
  } catch (error) {
    for (const server of servers) void server.stop(true);
    throw error;
  }
}
