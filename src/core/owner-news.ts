import { getApp } from './apps';
import type { AgentCaller } from './context';
import type { Store } from './db';
import type { LiveMap } from './live';
import { isFollowUp, takeBack, type OwnerCheck } from './owner-actions';
import { isUnmerged, parsePrNumber, splitNewsBody } from './pr-rules';
import { prThreads } from './pr-threads';
import { noteFixing, prsByTicket } from './prs';
import { markSeen } from './sessions';
import { artifactLine, hintLine, indent } from './ticket-text';
import { getTicket } from './tickets';
import type { OwnerAction, OwnerActionKind, PullRequest, TicketEvent, TicketStatus } from './types';

// What a session is told of the owner's actions on its tickets, with what to do about each: by its claim as
// they come, or in the prompt of Stripbay resuming it. The owner's words come first, before what GitHub said of the
// pull requests meanwhile: they are what he wants now.
export function newsLines(store: Store, ids: string[], actions: OwnerAction[]): string[] {
  const told = {
    closed: closedTickets(store, ids),
    approved: doneTickets(store, ids),
    byHand: mergedByHand(store, ids),
    prs: prsNow(store, ids),
  };
  const owners = actions.filter((action) => !action.journaled);
  const github = actions.filter((action) => action.journaled);
  return formatActions([...owners, ...github], store.home, told);
}

// The session was told: a claim started again repeats none of it. The owner's words on a ticket are work for
// it, taken back as they are passed on. So is a pull request to repair: the owner sees the agent on it.
export function markTold(store: Store, ids: string[], session: AgentCaller, check: OwnerCheck, live: LiveMap): void {
  takeBack(store, check.actions, session, live);
  const toRepair = check.actions.filter((action) => REPAIRS.has(action.kind)).map((action) => action.ticketId);
  for (const id of new Set(toRepair)) noteFixing(store, id, session);
  markSeen(store, ids, session.sessionId, check.since);
}

// What the hints of an action depend on, among the tickets listened on.
interface Told {
  closed: ReadonlySet<string>; // done or dropped now
  approved: ReadonlySet<string>; // done now
  byHand: ReadonlySet<string>; // of an app whose pull requests the owner merges himself, or has his agents merge
  prs: ReadonlyMap<string, PrNow[]>; // the pull requests of each ticket, as they stand now
}

// A pull request as it stands now, with the review threads left open on it.
interface PrNow extends Pick<PullRequest, 'number' | 'state'> {
  openThreads: number;
}

function closedTickets(store: Store, ids: string[]): Set<string> {
  return new Set(ids.filter((id) => CLOSED.has(getTicket(store, id).status)));
}

function doneTickets(store: Store, ids: string[]): Set<string> {
  return new Set(ids.filter((id) => getTicket(store, id).status === 'done'));
}

function mergedByHand(store: Store, ids: string[]): Set<string> {
  return new Set(ids.filter((id) => getApp(store, getTicket(store, id).app).manualMerge));
}

function prsNow(store: Store, ids: string[]): Map<string, PrNow[]> {
  return new Map(
    [...prsByTicket(store, ids)].map(([id, prs]) => [
      id,
      prs.map(({ url, number, state }) => ({
        number,
        state,
        openThreads: prThreads(store, url).filter((thread) => !thread.resolved).length,
      })),
    ]),
  );
}

// Each action, and what to do about it after the last one of a batch it applies to.
function formatActions(actions: OwnerAction[], home: string, told: Told): string[] {
  return actions.flatMap((action, index) => {
    const hint = hintsOf(action, told);
    const saidLater = actions.slice(index + 1).some((next) => hintsOf(next, told) === hint);
    const lines = actionLines(action, home, told);
    return saidLater ? lines : [...lines, ...hint.map(hintLine)];
  });
}

// The owner's words on a ticket he approved are not the instruction they are on an open one: the agent
// judges whether they reopen it. Unless he sent the ticket back to doing with them: they are work to follow up.
// Where Stripbay merges the pull requests, his words never ask the agent to. A pull request merged or closed since
// GitHub asked for work on it asks for none anymore. One he left open stays as it is.
function hintsOf(action: OwnerAction, told: Told): string[] {
  const { closed, byHand } = told;
  const words = action.comment !== null || action.note !== '';
  if (overPr(action, told)) return NO_HINT;
  if (isFollowUp(action)) return FOLLOW_UP;
  if (action.change?.prsLeftOpen) return words ? LEFT_OPEN_WITH_WORDS : LEFT_OPEN;
  if (action.kind === 'approved' && words) return APPROVED_WITH_WORDS;
  const hints = action.kind === 'comment' && closed.has(action.ticketId) ? WORDS_ON_CLOSED : HINTS[action.kind];
  return (byHand.has(action.ticketId) ? MERGING.get(hints) : hints) ?? hints ?? NO_HINT;
}

// "STORM-7 sent back: <comment title>", then the comment body, the note and the paths of attached files,
// indented.
function actionLines(action: OwnerAction, home: string, told: Told): string[] {
  if (action.journaled) return journaledLines(action, action.journaled, home, told);
  if (action.kind === 'requested') return [`${action.ticketId} requested for you: ${action.note}`];
  if (ENDED.has(action.kind)) return endedLines(action, home);
  const head = `${action.ticketId} ${actionLabel(action)}`;
  const { comment } = action;
  const texts = [comment?.body.trim() ?? '', action.note].filter(Boolean).flatMap((text) => text.split('\n'));
  const artifacts = (comment?.artifacts ?? []).map((artifact) => artifactLine(artifact, home));
  return [comment ? `${head}: ${comment.title}` : head, ...[...texts, ...artifacts].map(indent)];
}

// What Stripbay journaled of a pull request: one line, then what was written on GitHub, whole, and the files
// Stripbay attached, indented. Work it asked for on a pull request merged or closed since: that one line alone.
function journaledLines(action: OwnerAction, event: TicketEvent, home: string, told: Told): string[] {
  // Stripbay merges for approved tickets only: the outcome of the merge tells the approval too. A pull request
  // merged on GitHub does not approve its ticket.
  const approved = action.kind === 'merge blocked' || (action.kind === 'merged' && told.approved.has(action.ticketId));
  const head = `${action.ticketId}${approved ? ' approved, ' : ': '}${action.note}`;
  const over = overPr(action, told);
  if (over) return [`${head} ${overNote(action, over)}`];
  const { text } = splitNewsBody(event.body);
  const artifacts = event.artifacts.map((artifact) => artifactLine(artifact, home));
  return [head, ...[...(text ? text.split('\n') : []), ...artifacts].map(indent)];
}

// The pull request GitHub asked for work on, when it is merged or closed now. Null for any other action, and while a
// pull request of the ticket with that number is still open: two repositories may share it.
function overPr(action: OwnerAction, told: Told): PrNow | null {
  if (!action.journaled || !PR_WORK.has(action.kind)) return null;
  const number = parsePrNumber(action.journaled.title);
  const same = (told.prs.get(action.ticketId) ?? []).filter((pr) => pr.number === number);
  const [first] = same;
  return first && !same.some(isUnmerged) ? first : null;
}

// "[PR now merged, 2 threads left open: for information only]".
function overNote(action: OwnerAction, pr: PrNow): string {
  const { openThreads } = pr;
  const threads = action.kind === 'feedback' && openThreads ? `, ${threadCount(openThreads)} left open` : '';
  return `[PR now ${pr.state}${threads}: for information only]`;
}

function threadCount(count: number): string {
  return count === 1 ? '1 thread' : `${count} threads`;
}

// How the owner ends a request: handled, or with his verdict on a call auto mode refused.
const ENDED: ReadonlySet<OwnerActionKind> = new Set(['handled', 'allowed', 'refused']);

// "STORM-7 request handled: <its title>", then what the owner wrote about it and the paths of his files, indented.
function endedLines({ ticketId, kind, comment, note }: OwnerAction, home: string): string[] {
  const words = comment ? [comment.title, ...comment.body.trim().split('\n')].filter(Boolean) : [];
  const artifacts = (comment?.artifacts ?? []).map((artifact) => artifactLine(artifact, home));
  return [`${ticketId} request ${kind}: ${note}`, ...[...words, ...artifacts].map(indent)];
}

// The kind says what the owner did, and the hints where the ticket is now: only a bare status change, whose
// move is all there is to tell, spells it out, and so does an approval that leaves the pull requests open.
function actionLabel({ kind, change }: OwnerAction): string {
  if (kind === 'status' && change) return `status: ${change.from} → ${change.to}`;
  return change?.prsLeftOpen ? `${kind}, PR left open` : kind;
}

// What Stripbay tells the owner an agent is repairing, as soon as the agent is told.
const REPAIRS: ReadonlySet<OwnerActionKind> = new Set(['ci failed', 'merge blocked']);

// What GitHub says of a pull request that asks for work on it: none once it is merged or closed.
const PR_WORK: ReadonlySet<OwnerActionKind> = new Set(['feedback', 'ci failed', 'conflict', 'merge blocked']);

// What an agent does about each kind of action. It is told here, when it happens, rather than in the skill
// every agent reads again at every turn.
const CLOSED: ReadonlySet<TicketStatus> = new Set(['done', 'dropped']);
const NO_HINT: string[] = [];
const MERGE_YOURSELF =
  'Told to merge a PR yourself: gh pr merge <n> --squash --subject "<PR title> (#<n>)" --delete-branch. On GitLab: ' +
  'glab mr merge <n> --squash --squash-message "<PR title> (!<n>)" --remove-source-branch --yes.';
const OWNER_WORDS = [
  'The text is an instruction, and the ticket is yours again, in doing: do it, stripbay done again.',
];
const TIDIED = 'Stripbay removes the worktree and the branches of what it merged by itself';
const APPROVED = [
  'Accepted. A PR that Stripbay has to merge comes next, merged or not: wait for it.',
  `No such PR: stop its preview. ${TIDIED}: remove your worktree only if it never had a PR.`,
];
// Whatever the owner asks on a closed ticket, he learns it is over from the ticket: it goes back to doing, then to
// review with a new summary. Only words that ask nothing leave it where it is.
const MORE_TO_DO = [
  'He asks for anything (a deploy, a check, a message to draft, a folder to open, an answer): stripbay status ' +
    '<id> doing before you start, do it, then stripbay done <id> with a new summary, so he knows it is over. ' +
    'Code to change: on a new branch cut from the up-to-date default branch, stripbay done opens its PR.',
  'He asks for nothing (thanks, goodbye, a fact to note): leave the ticket as it is.',
];
const FOLLOW_UP = [
  'Accepted, and what he wrote is your next step: the ticket is yours again, in doing. A PR that Stripbay has to ' +
    'merge comes next, merged or not: wait for it before you act on his words.',
  'Then do it, and stripbay done <id> with a new summary: the ticket goes back to review, he knows it is over. ' +
    'Code to change: on a new branch cut from the up-to-date default branch, stripbay done opens its PR.',
];
const LEFT_OPEN = [
  'Accepted without its PR: it stays open for others to take on, Stripbay does not merge it and neither do you.',
  'Stop its preview, leave the worktree and the branches: the PR still needs them.',
];
const APPROVED_WITH_WORDS = [
  ...APPROVED,
  'What he wrote with the approval is for you to do next, once that PR is merged.',
  ...MORE_TO_DO,
];
const LEFT_OPEN_WITH_WORDS = [...LEFT_OPEN, ...MORE_TO_DO];
const WORDS_ON_CLOSED = [
  'The ticket is closed and his words are still for you, once Stripbay has merged its PR if it has not yet.',
  ...MORE_TO_DO,
];
// The hints of the owner's words, in an app whose pull requests are merged by hand.
const MERGING: ReadonlyMap<string[] | undefined, string[]> = new Map([
  [OWNER_WORDS, [...OWNER_WORDS, MERGE_YOURSELF]],
  [WORDS_ON_CLOSED, [...WORDS_ON_CLOSED, MERGE_YOURSELF]],
]);
const HINTS: Partial<Record<OwnerActionKind, string[]>> = {
  approved: APPROVED,
  merged: [
    `Stop its preview. ${TIDIED}: leave them.`,
    "Apply the post-merge steps of the repo's CLAUDE.md, if any. Log nothing: the merge is journaled.",
  ],
  'merge blocked': [
    'Never merge it yourself. Repair it on its branch and commit, then push the branch of a PR: Stripbay tries ' +
      'again by itself.',
    'A conflict: merge the default branch in. Only the user can lift it: stripbay comment it once, keep waiting.',
  ],
  'ci failed': [
    'The end of the log of each failed job is attached. Fix the cause on the branch of the PR and push.',
    'A job that only reports another failure: skip it. A flake unrelated to your diff: gh run rerun <run> ' +
      '--failed (glab ci retry <job> on GitLab) once, stripbay blocked if it fails again.',
  ],
  conflict: ['Merge the default branch into the branch of the PR, resolve and push.'],
  feedback: [
    'Each point is a hypothesis: check it against the code. Fix what is right the simplest way, decline ' +
      'hypothetical edge cases and speculative abstractions. Commit and push.',
    'Then stripbay resolve <thread>... "<two sentences at most, in English: what you did, or why not>": Stripbay ' +
      'signs the reply, gives none to a bot, and resolves the threads.',
    'Then one stripbay log <id> decision for the whole review, in the language of the ticket: what you fixed and ' +
      'declined in the title, why in the body. The owner reads it there, not in your conversation.',
    'A real design disagreement with a colleague: leave the thread open, stripbay blocked asks the owner.',
  ],
  'sent back': OWNER_WORDS,
  answered: OWNER_WORDS,
  handled: [
    'His words say whether he did it, lets you go ahead, or refuses: act on them and carry on.',
    'It changes work you already handed over: stripbay status <id> doing, then stripbay done again.',
  ],
  requested: [
    'Auto mode refused you that call, and Stripbay asked the owner to allow it: no stripbay request of your own.',
    'Carry on with the rest. His verdict comes here: never make the call another way in the meantime.',
  ],
  allowed: [
    'The owner allowed it in Stripbay: make the very same call again, unchanged.',
    'A hook of Stripbay lets it through for your session on this ticket, whatever auto mode said of it before.',
  ],
  refused: ['Do not make that call, nor a variant of it. Go on without it, or stripbay blocked if you cannot.'],
  comment: OWNER_WORDS,
  dropped: [
    'Stop working on it and stop its preview. Stripbay removes the worktree of its closed PR and keeps the ' +
      'branch: remove your worktree only if it never had a PR.',
  ],
};
