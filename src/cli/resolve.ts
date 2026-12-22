import { readCaller, type Caller } from '../core/context';
import { nowIso, openStore, writeTx, type Store } from '../core/db';
import { StripbayError } from '../core/errors';
import { insertEvent } from '../core/events';
import { parseThreadRef, signReply, wantsReply } from '../core/pr-rules';
import type { PrHost } from '../core/pr-sync';
import { getThread, markThreadResolved } from '../core/pr-threads';
import { getPr, requirePrRef } from '../core/prs';
import { recordAgent } from '../core/sessions';
import type { ReviewThread } from '../core/types';
import { prHost } from '../git/pr-host';
import { expectPositionals, parseCommand } from './args';
import { usageOf } from './help';

// stripbay resolve <thread>... ["<reply>"]: answers the review threads and resolves them where the pull request is.
export async function resolve(args: string[]): Promise<string> {
  const { positionals } = parseCommand(args, {});
  expectPositionals('resolve', positionals, 1, Infinity);
  const store = openStore();
  const caller = readCaller();
  const { refs, reply } = splitReply(positionals);
  const threads = refs.map((ref) => getThread(store, ref));
  const host = prHost();
  const lines: string[] = [];
  for (const thread of threads) lines.push(await resolveThread(store, host, thread, reply, caller));
  return lines.join('\n');
}

// The threads, then the reply when the last word is not one of them.
function splitReply(positionals: string[]): { refs: string[]; reply: string | null } {
  const last = positionals.at(-1) ?? '';
  const reply = parseThreadRef(last) === null ? last.trim() : null;
  const refs = reply === null ? positionals : positionals.slice(0, -1);
  if (!refs.length || reply === '') throw new StripbayError('invalid', usageOf('resolve'));
  return { refs: [...new Set(refs.map((ref) => ref.toLowerCase()))], reply };
}

// A reply goes to a person only: nobody reads the one given to an app. Journaled on the tickets of the pull
// request, so the owner sees the review was dealt with.
async function resolveThread(
  store: Store,
  host: PrHost,
  thread: ReviewThread,
  reply: string | null,
  caller: Caller,
): Promise<string> {
  const pr = requirePrRef(thread.prUrl);
  const replies = reply !== null && wantsReply(thread);
  if (reply !== null && replies) await host.reply(pr, thread.id, caller.author === 'agent' ? signReply(reply) : reply);
  await host.resolve(pr, thread.id);
  writeTx(store, () => {
    const at = nowIso();
    markThreadResolved(store, thread.ref);
    const title = `Resolved ${thread.ref} on PR #${pr.number}${replies ? ', with a reply' : ''}`;
    for (const { ticketId } of getPr(store, pr.url)?.links ?? []) {
      recordAgent(store, ticketId, caller, at);
      insertEvent(store, ticketId, { kind: 'system', title, body: pr.url }, caller, at);
    }
  });
  const told = reply === null ? '' : replies ? ', reply posted' : ', no reply to an app';
  return `${thread.ref} resolved on PR #${pr.number}${told}`;
}
