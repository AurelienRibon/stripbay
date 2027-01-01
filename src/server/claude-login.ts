import { openToLogIn, type ClaudeLoginReader } from '../core/claude-login';
import type { Store } from '../core/db';
import { StripbayError } from '../core/errors';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import type { ClaudeLogin, JournalKind } from '../core/types';
import type { ChangeHub } from './changes';
import { guarded, json, type ServerContext } from './http';

// GET: whether Claude Code is logged in, as last read. Null when Stripbay does not know.
// POST: opens a terminal where the owner logs in.
export function claudeLoginRoutes(ctx: ServerContext) {
  return {
    '/api/claude-login': {
      GET: guarded(ctx, () => json(ctx.claudeLogin?.latest() ?? null)),
      POST: guarded(ctx, async () => json({ opened: await openToLogIn(ctx.store, ctx.terminals) }), { writes: false }),
    },
  };
}

// Before what the owner or a session asks of Claude. Called before anything is written: refused, his words are still
// in the field he typed them in.
export async function requireClaudeLogin(ctx: ServerContext): Promise<void> {
  if (await isLoggedOut(ctx)) {
    throw new StripbayError('conflict', 'Claude Code is logged out: log in first, then try again');
  }
}

// Starts the work that waits for Claude. Logged out, it goes on waiting: the login coming back is a change, and what
// starts work on a change starts it then.
export async function startWaiting<T>(ctx: ServerContext, waiting: () => T[], start: (one: T) => void): Promise<void> {
  if (!waiting().length || (ctx.claudeLogin && (await isLoggedOut(ctx)))) return;
  for (const one of waiting()) start(one);
}

export interface ClaudeLoginWatch {
  latest(): ClaudeLogin | null; // null until Claude Code told it once
  check(): Promise<ClaudeLogin | null>; // reads it again now
  stop(): void;
}

export const CLAUDE_LOGIN_EVERY_MS = 60_000;
// Logged out: the owner logs in, and the pages follow.
const OUT_EVERY_MS = 2000;

// Reads the login now, then every minute, and every 2 seconds while it is out. A reading that fails is journaled and
// leaves the last one in place: what Stripbay does not know stops nobody. `onTurn`: the login went or came back.
export function watchClaudeLogin(
  store: Store,
  read: ClaudeLoginReader,
  changes: ChangeHub,
  { onRun = () => {}, onTurn = () => {} }: { onRun?: () => void; onTurn?: () => void } = {},
  { everyMs = CLAUDE_LOGIN_EVERY_MS, outEveryMs = OUT_EVERY_MS } = {},
): ClaudeLoginWatch {
  let latest: ClaudeLogin | null = null;
  let reading: Promise<ClaudeLogin | null> | null = null;
  const note = (kind: JournalKind, title: string, detail = '') =>
    recordJournal(store, { source: 'doctor', kind, title, detail });
  const look = async () => {
    try {
      const login = await read();
      const turned = (login === 'out') !== (latest === 'out');
      latest = login;
      if (turned) {
        if (login === 'out') note('problem', WENT_OUT);
        else note('action', CAME_BACK);
        onTurn();
        changes.notify();
      }
    } catch (error) {
      note('problem', READ_FAILED, failureDetail(error));
    }
    onRun();
    return latest;
  };
  const check = () => (reading ??= look().finally(() => (reading = null)));
  void check();
  const always = setInterval(() => void check(), everyMs);
  const out = setInterval(() => {
    if (latest === 'out') void check();
  }, outEveryMs);
  return {
    latest: () => latest,
    check,
    stop: () => {
      clearInterval(always);
      clearInterval(out);
    },
  };
}

// What the last reading found, for the list of loops.
export function claudeLoginState(login: ClaudeLogin | null): string {
  if (!login) return '';
  return login === 'in' ? 'logged in' : 'logged out';
}

async function isLoggedOut(ctx: ServerContext): Promise<boolean> {
  return (await ctx.claudeLogin?.check()) === 'out';
}

const WENT_OUT = 'Claude Code is logged out: what needs it waits';
const CAME_BACK = 'Claude Code is logged in again';
const READ_FAILED = 'Could not read the login of Claude Code';
