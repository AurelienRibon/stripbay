import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, type LucideIcon } from 'lucide-vue-next';
import {
  CI_FAILED,
  CONFLICT,
  forgeName,
  isCiRed,
  isRecheckingConflict,
  isUnmerged,
  mergeVerdict,
  SHORT_SHA,
} from '../../../src/core/pr-rules';
import type { App, LocalMerge, PrState, PullRequest, TicketDetail, TicketStatus } from '../../../src/core/types';
import type { Tone } from './meta';

// How pull requests read on screen: labels and tones of their state, CI, reviews and merge.

export interface Fact {
  label: string;
  tone: Tone;
  working?: boolean; // someone is on it right now
}

export const PR_STATE_META: Record<PrState, Fact & { icon: LucideIcon }> = {
  open: { label: 'Open', tone: 'green', icon: GitPullRequest },
  draft: { label: 'Draft', tone: 'muted', icon: GitPullRequestDraft },
  merged: { label: 'Merged', tone: 'violet', icon: GitMerge },
  closed: { label: 'Closed', tone: 'muted', icon: GitPullRequestClosed }, // a choice, not a failure
  unknown: { label: 'Not read yet', tone: 'muted', icon: GitPullRequest },
};

// Where an approved ticket shows where its merge stands. In review or blocked, the owner has to act first.
const MERGE_SHOWN: ReadonlySet<TicketStatus> = new Set(['done', 'doing']);

type PrStanding = Pick<PullRequest, 'state' | 'checks' | 'review' | 'mergeable'> &
  Partial<Pick<PullRequest, 'ciFixingSince'>>;

// Most urgent first: what a single indicator shows for several pull requests.
const URGENCY: Tone[] = ['red', 'amber', 'green', 'muted', 'violet'];

const RECHECKING: Fact = { label: 'Checking for conflicts', tone: 'amber', working: true };
const FIXING_CI: Fact = { label: 'Fixing CI', tone: 'amber', working: true };

// CI, reviews and conflicts of a pull request still to merge. Nothing once it is merged or closed. A brief read
// from GitHub (PrBrief) has them too, without what Stripbay knows of an agent fixing its CI.
export function prFacts(pr: PrStanding): Fact[] {
  if (pr.state !== 'open' && pr.state !== 'draft') return [];
  const facts: Fact[] = [];
  if (pr.checks === 'passing') facts.push({ label: 'CI passing', tone: 'green' });
  if (pr.checks === 'pending') facts.push({ label: 'CI running', tone: 'amber' });
  if (pr.checks === 'failing') facts.push(pr.ciFixingSince ? FIXING_CI : { label: CI_FAILED, tone: 'red' });
  if (pr.review === 'approved') facts.push({ label: 'Review approved', tone: 'green' });
  if (pr.review === 'changes_requested') facts.push({ label: 'Changes requested', tone: 'red' });
  if (pr.review === 'review_required') facts.push({ label: 'Review required', tone: 'amber' });
  if (pr.mergeable === 'conflicting') facts.push({ label: 'Conflicts', tone: 'red' });
  return facts;
}

// One tone for the whole pull request: its worst news, else its state.
export function prTone(pr: PullRequest): Tone {
  if (pr.mergeBlocker) return blockerNote(pr).tone;
  return mostUrgent([PR_STATE_META[pr.state].tone, ...prFacts(pr).map((fact) => fact.tone)]);
}

export function mostUrgent(tones: Tone[]): Tone {
  return URGENCY.find((tone) => tones.includes(tone)) ?? 'muted';
}

// "PR #12, open, CI failed"
export function prSentence(pr: PullRequest): string {
  const facts = [PR_STATE_META[pr.state].label, ...prFacts(pr).map((fact) => fact.label)];
  if (pr.mergeBlocker) facts.push(blockerNote(pr).label);
  return `PR #${pr.number}, ${facts.join(', ').toLowerCase()}`;
}

// Where the pull requests are: "GitHub", "GitLab", or both.
export function forgesOf(prs: PullRequest[]): string {
  return [...new Set(prs.map((pr) => forgeName(pr.url)))].join(' and ');
}

// What keeps Stripbay from merging an approved pull request, for one that has a blocker. A conflict GitHub is
// checking again is not announced as still there.
export function blockerNote(pr: PullRequest): Fact {
  if (isRecheckingConflict(pr)) return RECHECKING;
  return { label: `Not merged: ${pr.mergeBlocker}`, tone: 'red' };
}

// Approving the ticket has Stripbay merge pull requests of it: some are still open, and the app is not merged by
// hand. An app not loaded yet is taken as merged by Stripbay, the common case.
export function mergesOnApproval(ticket: Pick<TicketDetail, 'prs'>, app: App | undefined): boolean {
  return app?.manualMerge !== true && ticket.prs.some(isUnmerged);
}

// Pull requests the owner approved with the ticket and that Stripbay has not merged yet: the ticket is closed, or
// back in doing for its agent to follow up.
export function awaitingMerge(
  ticket: Pick<TicketDetail, 'id' | 'status' | 'prs'>,
  app: App | undefined,
): PullRequest[] {
  if (!MERGE_SHOWN.has(ticket.status) || !app || app.manualMerge) return [];
  return ticket.prs.filter((pr) => isUnmerged(pr) && isApproved(pr, ticket.id));
}

// Where the merge of an approved pull request stands. `otherTickets` still wait for an approval. A blocker an
// agent is fixing needs nobody else.
export function mergeProgress(pr: PullRequest, otherTickets: string[]): Fact {
  if (isRecheckingConflict(pr)) return RECHECKING;
  if (pr.mergeBlocker && pr.fixingSince) return { label: fixingLabel(pr.mergeBlocker), tone: 'amber', working: true };
  if (pr.mergeBlocker) return blockerNote(pr);
  if (otherTickets.length) return { label: `Waiting for the approval of ${otherTickets.join(', ')}`, tone: 'amber' };
  if (pr.refreshError) return { label: `Waiting: Stripbay cannot read ${forgeName(pr.url)}`, tone: 'amber' };
  const verdict = mergeVerdict(pr);
  if (verdict.action === 'blocked') return { label: `Not merged: ${verdict.why}`, tone: 'red' };
  if (verdict.action === 'wait') return { label: `Waiting: ${verdict.why}`, tone: 'amber' };
  return { label: 'Merging', tone: 'violet' };
}

// Where the merge of an approved ticket stands: its most urgent pull request still to merge. Null once nothing
// is left to merge. `name` says how to call the tickets that still wait for an approval.
export function ticketMergeProgress(
  ticket: Pick<TicketDetail, 'id' | 'status' | 'prs'>,
  app: App | undefined,
  name: (ticketId: string) => string = (id) => id,
): Fact | null {
  const progress = awaitingMerge(ticket, app).map((pr) =>
    mergeProgress(pr, unapprovedTickets(pr, ticket.id).map(name)),
  );
  const tone = mostUrgent(progress.map((fact) => fact.tone));
  return progress.find((fact) => fact.tone === tone) ?? null;
}

// Where there is no GitHub, the approved branch of the ticket Stripbay has not merged yet (core/local-merges.ts).
export function awaitingLocalMerge(
  ticket: Pick<TicketDetail, 'status' | 'localMerge'>,
  app: App | undefined,
): LocalMerge | null {
  const merge = ticket.localMerge;
  if (!merge || !MERGE_SHOWN.has(ticket.status) || !app || app.manualMerge) return null;
  return merge.approved && !merge.mergedAt ? merge : null;
}

// Where the merge of the approved branch stands. A blocker an agent is fixing needs nobody else.
export function localMergeProgress(merge: LocalMerge): Fact {
  if (merge.blocker && merge.fixingSince) return { label: fixingLabel(merge.blocker), tone: 'amber', working: true };
  if (merge.blocker) return { label: `Not merged: ${merge.blocker}`, tone: 'red' };
  return { label: 'Merging', tone: 'violet' };
}

// "Merged into main as 4f2a9c1": what became of the branch of the ticket, where there is no GitHub.
export function localMergeFact(merge: LocalMerge): Fact {
  const into = `into ${merge.base}`;
  if (merge.mergedAt) {
    const commit = merge.mergeCommit ? ` as ${merge.mergeCommit.slice(0, SHORT_SHA)}` : '';
    return { label: `Merged ${into}${commit}`, tone: 'violet' };
  }
  return merge.approved ? localMergeProgress(merge) : { label: `Goes ${into} once approved`, tone: 'muted' };
}

// An agent fixing the red CI of a pull request of the ticket, before any merge is in sight.
export function ciRepair(prs: PullRequest[]): Fact | null {
  return prs.some((pr) => isCiRed(pr) && pr.ciFixingSince !== null) ? FIXING_CI : null;
}

// Tickets sharing the pull request that the owner has not approved yet.
export function unapprovedTickets(pr: PullRequest, ticketId: string): string[] {
  return pr.links.filter((link) => link.ticketId !== ticketId && !link.approved).map((link) => link.ticketId);
}

function isApproved(pr: PullRequest, ticketId: string): boolean {
  return pr.links.some((link) => link.ticketId === ticketId && link.approved);
}

function fixingLabel(blocker: string): string {
  if (blocker === CONFLICT) return 'Resolving conflict';
  return blocker === CI_FAILED ? FIXING_CI.label : `Fixing: ${blocker}`;
}
