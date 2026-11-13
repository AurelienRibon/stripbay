import { checkNotHeld } from '../core/claim';
import { readCaller } from '../core/context';
import { nowIso, openStore, writeTx } from '../core/db';
import { readLiveSessions } from '../core/live';
import { whatToFix } from '../core/pr-rules';
import { linkPr, markFixing, requirePrRef, unlinkPr } from '../core/prs';
import { getTicket } from '../core/tickets';
import { arg, expectPositionals, parseCommand } from './args';

// docket pr <url> <id>... [--remove] [--force]: links a pull request to the tickets it covers.
export function pr(args: string[]): string {
  const { values, positionals } = parseCommand(args, { remove: { type: 'boolean' }, force: { type: 'boolean' } });
  expectPositionals('pr', positionals, 2, Infinity);
  const store = openStore();
  const live = readLiveSessions();
  const caller = readCaller(live);
  const ref = requirePrRef(arg(positionals, 0));
  const ids = [...new Set(positionals.slice(1).map((id) => getTicket(store, id).id))];
  for (const id of ids) checkNotHeld(store, id, caller, live, values.force ?? false);
  const change = values.remove ? unlinkPr : linkPr;
  writeTx(store, () => {
    const at = nowIso();
    for (const id of ids) change(store, id, ref.url, caller, at);
  });
  return `${values.remove ? 'Unlinked' : 'Linked'} PR #${ref.number} ${values.remove ? 'from' : 'to'} ${ids.join(', ')}`;
}

// docket fixing <id>: the agent tells the owner it is fixing the red CI of the ticket's pull requests, or what
// keeps Docket from merging them.
export function fixing(args: string[]): string {
  const { positionals } = parseCommand(args, {});
  expectPositionals('fixing', positionals, 1, 1);
  const store = openStore();
  const caller = readCaller(readLiveSessions());
  const id = getTicket(store, arg(positionals, 0)).id;
  const prs = writeTx(store, () => markFixing(store, id, caller, nowIso()));
  return prs.map((pr) => `PR #${pr.number} shown as being fixed: ${whatToFix(pr)}`).join('\n');
}
