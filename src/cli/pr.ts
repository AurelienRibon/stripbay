import { checkNotHeld } from '../core/claim';
import { readCaller } from '../core/context';
import { nowIso, openStore, writeTx } from '../core/db';
import { readLiveSessions } from '../core/live';
import { linkPr, requirePrRef, unlinkPr } from '../core/prs';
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
