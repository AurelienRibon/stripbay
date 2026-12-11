import { existsSync } from 'node:fs';
import { getApp } from '../core/apps';
import { StripbayError } from '../core/errors';
import { checkResettable, resetTicket } from '../core/reset';
import { getTicketDetail } from '../core/tickets';
import type { TicketDetail } from '../core/types';
import { mainCheckout } from '../git/tidy';
import { findTicketWork, removeTicketWork } from '../git/worktree';
import { journaled } from './agents';
import type { ServerContext } from './http';
import { stopProcessesIn } from './processes';

// The owner starts a ticket over (core/reset.ts). Its agents in the background are stopped and leave Claude Code's
// list first, then what they left in the repositories goes, uncommitted work included: an agent launched on it again
// would take up their worktree and branch (git/worktree.ts). What resists leaves the ticket as it was.
export async function resetTicketWork(ctx: ServerContext, ref: string): Promise<TicketDetail> {
  const ticket = getTicketDetail(ctx.store, ref, ctx.readLive());
  checkResettable(ticket);
  const work = { done: `${ticket.id} reset`, failed: `${ticket.id} not reset` };
  return journaled(ctx, ticket.id, work, async () => {
    await stopAgents(ctx, ticket);
    const removed = await removeWork(ctx, ticket);
    return resetTicket(ctx.store, ticket.id, ctx.readLive(), removed);
  });
}

// `claude stop` waits for the process to end: the reset then finds it gone.
async function stopAgents(ctx: ServerContext, ticket: TicketDetail): Promise<void> {
  const running = ticket.sessions.flatMap(({ sessionId, live }) =>
    live?.jobId ? [{ sessionId, jobId: live.jobId, pid: live.pid }] : [],
  );
  if (running.length === 0) return;
  const launcher = ctx.launcher;
  if (!launcher) throw new StripbayError('invalid', 'This server stops no agent');
  for (const { sessionId, jobId, pid } of running) {
    await launcher.stop(jobId, pid);
    await launcher.remove(sessionId);
  }
}

// In the repositories of its app and of the folders its agents worked in. What still runs in a worktree (a
// preview, a dev server) is stopped before it goes.
async function removeWork(ctx: ServerContext, ticket: TicketDetail): Promise<string[]> {
  const removed: string[] = [];
  for (const root of await repositories(ctx, ticket)) {
    const work = await findTicketWork(root, ticket.id.toLowerCase());
    for (const worktree of work.worktrees) await stopProcessesIn(worktree);
    removed.push(...(await removeTicketWork(work)));
  }
  return removed;
}

async function repositories(ctx: ServerContext, ticket: TicketDetail): Promise<Set<string>> {
  const folders = [...getApp(ctx.store, ticket.app).paths, ...ticket.sessions.map((session) => session.cwd)];
  const roots = new Set<string>();
  for (const folder of folders.filter((path) => existsSync(path))) {
    const root = await mainCheckout(folder);
    if (root) roots.add(root);
  }
  return roots;
}
