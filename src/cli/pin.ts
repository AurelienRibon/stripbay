import { getApp } from '../core/apps';
import { ticketArtifacts } from '../core/artifacts';
import { openStore, type Store } from '../core/db';
import { StripbayError } from '../core/errors';
import { pinArtifact, pinPath } from '../core/pins';
import { getTicket } from '../core/tickets';
import type { Artifact, Pin, Ticket } from '../core/types';
import { arg, expectPositionals, parseCommand } from './args';

// stripbay pin <id> <artifact>...: keeps artifacts of the ticket on the page of its app, named as stripbay show prints
// them. Unpinning, which deletes the copy, is left to the owner in the UI.
export function pin(args: string[]): string {
  const { positionals } = parseCommand(args, {});
  expectPositionals('pin', positionals, 2, Infinity);
  const store = openStore();
  const ticket = getTicket(store, arg(positionals, 0));
  const artifacts = ticketArtifacts(store, ticket.id);
  const chosen = positionals.slice(1).map((name) => artifactNamed(artifacts, name, ticket));
  const appName = getApp(store, ticket.app).name;
  return chosen.map((artifact) => pinnedLine(store, pinArtifact(store, artifact.id), appName)).join('\n');
}

// The latest artifact of that name: an agent attaching a report again means its new version.
function artifactNamed(artifacts: Artifact[], name: string, ticket: Ticket): Artifact {
  const found = artifacts.findLast((artifact) => artifact.name === name);
  if (found) return found;
  const names = [...new Set(artifacts.map((artifact) => artifact.name))];
  const known = names.length ? `: ${names.join(', ')}` : ', it has none';
  throw new StripbayError('not_found', `${ticket.id} has no artifact named "${name}"${known}`);
}

function pinnedLine(store: Store, pin: Pin, appName: string): string {
  return `Pinned ${pin.name} to ${appName} → ${pinPath(store.home, pin) ?? pin.url}`;
}
