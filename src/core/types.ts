// Data model shared by the core library, the CLI, the HTTP API and the web UI.
// JSON over HTTP uses exactly these shapes. Timestamps are ISO 8601 UTC strings.

export const TICKET_TYPES = ['bug', 'feature', 'idea', 'chore'] as const;
export type TicketType = (typeof TICKET_TYPES)[number];

// backlog: not ready to be worked on (raw ideas, things to refine).
// todo: ready, an agent may pick it.
// doing: claimed by an agent session.
// blocked: the agent needs an answer from the user.
// review: the agent is finished, the user must validate.
// done / dropped: closed.
export const TICKET_STATUSES = ['backlog', 'todo', 'doing', 'blocked', 'review', 'done', 'dropped'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

// The statuses in which the owner may set a ticket aside as waiting on someone else (a colleague's review, an
// answer from outside): it keeps its status, and calls for nobody until it stops waiting.
export const WAITING_STATUSES = ['review', 'blocked'] as const satisfies readonly TicketStatus[];
export type WaitingStatus = (typeof WAITING_STATUSES)[number];

// What it waits for is read in the list at a glance: one short line.
export const WAITING_REASON_MAX = 120;

export const PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];

// progress: a major step was completed.
// problem / solution: something went wrong / how it was resolved.
// decision: a choice the user should know about.
// question: the agent cannot go on without the user (moves the ticket to blocked).
// request: the agent needs the user for one thing and goes on with the rest (the ticket keeps its status).
// comment: written by the user, from the UI.
// summary: final report when the agent hands the ticket over for review.
// aside: a side question of the owner, answered by a copy of the agent's session: the agent is told nothing.
// system: automatic entries (created, claimed, status changes).
export const EVENT_KINDS = [
  'progress',
  'problem',
  'solution',
  'decision',
  'question',
  'request',
  'comment',
  'summary',
  'aside',
  'system',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

// The models an agent launched from a ticket can run on, by the alias Claude Code takes, lightest first. An alias
// runs the latest version of its family: which one, the transcript of the session tells (AgentSetup).
export const AGENT_MODELS = ['haiku', 'sonnet', 'opus', 'fable'] as const;
export type AgentModel = (typeof AGENT_MODELS)[number];

export const AGENT_MODEL_NAMES: Record<AgentModel, string> = {
  haiku: 'Haiku',
  sonnet: 'Sonnet',
  opus: 'Opus',
  fable: 'Fable',
};

// How hard the agent thinks, as Claude Code names the levels, lightest first.
export const AGENT_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AgentEffort = (typeof AGENT_EFFORTS)[number];

// The agent to start on a ticket: its model, and how hard it thinks.
export interface AgentLaunch {
  model: AgentModel;
  effort: AgentEffort;
}

export const ARTIFACT_KINDS = ['image', 'video', 'html', 'file', 'link'] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

// stripbay: written by Stripbay itself, on its own schedule (a pull request it merged, or could not).
export type Author = 'agent' | 'user' | 'stripbay';

export interface App {
  key: string; // slug used on the command line: "storm"
  name: string; // display name: "STORM"
  prefix: string; // ticket id prefix: "STORM" gives STORM-12
  color: string; // hex accent used by the UI
  paths: string[]; // directory prefixes used to infer the app from a cwd
  private: boolean; // left out of the web UI while it hides private apps (screenshots)
  manualMerge: boolean; // the owner merges pull requests on GitHub himself: Stripbay never merges them
  tags: AppTag[]; // the only tags its tickets may carry
  // What the owner tells every agent on its tickets, what it may do without asking included: printed with each
  // ticket, and a rule of auto mode in the sessions Stripbay launches.
  agentInstructions: string;
  createdAt: string;
}

// A tag the tickets of an app may carry, with the color it always shows in.
export interface AppTag {
  name: string; // lowercase: "ingest"
  color: string; // hex, set once when the tag is added (tag-rules.ts)
}

export interface AppWithCounts extends App {
  counts: Record<TicketStatus, number>;
  waiting: Record<WaitingStatus, number>; // of those counts, the tickets set aside as waiting on someone else
  unmerged: number; // approved tickets with a pull request Stripbay could not merge and no agent is fixing
  requests: number; // requests of agents still calling for the owner, on its tickets
  working: number; // agents working on a turn right now, as counted by workingByApp
  formerPrefixes: string[]; // prefixes the app's tickets had before a rename, still found by them
  tagCounts: Record<string, number>; // how many tickets carry each of its tags, absent when none
  pullsUrl: string | null; // "https://github.com/<owner>/<repo>/pull", from its latest linked PR: #12 links there
}

// An app as the server lists it. `setup`: what is left before an agent can start in it, null when nothing is.
export interface ListedApp extends AppWithCounts {
  setup: AppSetup | null;
}

export interface AppSetup {
  left: SetupStep;
  folder: string | null; // as the owner reads it: ~/Dev/storm
}

// The first thing left, each needs the one before. folder: the app has none. project-folder: it has the home folder,
// where Claude Code starts no agent. trust: Claude Code has not asked the owner whether he trusts the folder.
export type SetupStep = 'folder' | 'project-folder' | 'trust';

// Body of POST /api/apps.
export interface NewApp {
  key: string;
  name: string;
  prefix: string;
  color?: string;
  paths?: string[];
  private?: boolean;
  manualMerge?: boolean;
  tags?: string[];
  agentInstructions?: string;
}

// Body of PATCH /api/apps/:key. A new prefix renames the app's tickets, their former ids still find them.
export interface AppPatch {
  key?: string;
  prefix?: string;
  name?: string;
  color?: string;
  paths?: string[];
  private?: boolean;
  manualMerge?: boolean;
  tags?: TagEdit[]; // the whole list: a tag still there keeps its color, a tag gone leaves the tickets
  agentInstructions?: string;
}

// A tag of the list an app is given. `from`: the name it had, when it is renamed: it keeps its color, and its
// tickets carry the new name.
export interface TagEdit {
  name: string;
  from?: string;
}

export interface Ticket {
  id: string; // "STORM-12"
  app: string; // App.key
  seq: number;
  type: TicketType;
  status: TicketStatus;
  priority: Priority;
  title: string;
  body: string; // markdown
  tags: string[]; // names of tags of its app
  branch: string | null;
  slug: string | null; // a few English words naming it, for its branch: chart-flicker-on-phones
  pendingAgent: AgentLaunch | null; // the agent the server launches by itself: after the rewrite, or at startAt
  startAt: string | null; // when its scheduled agent starts, null for a ticket not scheduled
  waiting: TicketWaiting | null; // set aside by the owner as waiting on someone else, null while it calls for him
  createdBy: Author;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}

// A ticket in review or blocked the owner set aside: what it waits for, in one line, and since when.
export interface TicketWaiting {
  reason: string; // "the colleague's review of the PR", empty when the owner gave none
  since: string;
}

// Body of PUT /api/tickets/:id/waiting: the ticket waits on someone else, for that reason.
export interface WaitingInput {
  reason: string; // one line, may be empty
}

// Body of POST /api/tickets.
export interface NewTicket {
  app: string; // key or prefix
  title: string;
  type?: TicketType;
  priority?: Priority;
  status?: TicketStatus;
  body?: string;
  tags?: string[];
  agent?: AgentLaunch; // launched by the server once the new ticket is rewritten
}

// Body of PUT /api/tickets/:id/schedule: Stripbay launches the agent on the ticket at that time, by itself.
export interface TicketSchedule {
  startAt: string; // ISO 8601
  agent: AgentLaunch;
}

// Body of PATCH /api/tickets/:id. Absent fields are left unchanged, null clears the branch.
// `approve`, with status doing: the owner approves the work and its agent follows up on his comment.
// `leavePrsOpen`, with status done: the owner closes the ticket without approving its pull requests: they stay
// open, Stripbay merges none of them.
export interface TicketPatch {
  title?: string;
  body?: string;
  type?: TicketType;
  priority?: Priority;
  status?: TicketStatus;
  approve?: boolean;
  leavePrsOpen?: boolean;
  tags?: string[];
  branch?: string | null;
}

// Body of POST /api/tickets/:id/move: the app a ticket created in the wrong one goes to.
export interface TicketMove {
  app: string; // App.key
}

// Row of a ticket list: the ticket plus what the UI needs to render a line without extra requests.
export interface TicketSummary extends Ticket {
  eventCount: number; // journal entries, system events excluded
  artifactCount: number;
  // Last journal entry of the work: system events and side questions excluded.
  lastEvent: Pick<TicketEvent, 'kind' | 'title' | 'createdAt'> | null;
  openRequests: number; // requests of its agent still calling for the owner
  sessions: TicketSession[];
  prs: PullRequest[];
  rewriting: boolean; // new, it waits for a language model to rewrite it
}

export interface TicketDetail extends Ticket {
  appTags: string[]; // the tags its app allows
  agentInstructions: string; // of its app
  events: TicketEvent[]; // oldest first
  sessions: TicketSession[];
  prs: PullRequest[]; // oldest link first
  threads: ReviewThread[]; // the review threads of its pull requests nobody resolved yet
  localMerge: LocalMerge | null; // its branch, in a repository Stripbay opens no pull request for
  conclusion: Conclusion | null; // of a ticket closed as done: null while it is open, or when it was never asked one
}

// What a ticket closed as done changed outside its code, kept at its top: written by a language model from its
// timeline and from what its agent said once it closed (conclusions.ts), and again when something new is told of it.
export interface Conclusion {
  content: ConclusionContent | null; // null until a model wrote one
  writtenAt: string | null; // when the last try ended
  error: string | null; // why that try wrote none, null otherwise
  pending: boolean; // one is on its way: the first, or the one the owner asked for
}

// Two lists, each item a line of inline markdown, both empty for most tickets. The change of the code is not told:
// the owner knows it, and the page lists its pull requests beside.
export interface ConclusionContent {
  effects: string[]; // what was done for real outside the code: a server deployed, a secret set, a service restarted
  left: string[]; // what the owner must still do or check, empty when nothing is
}

// The branch of a ticket Stripbay merges into the default branch on this machine once the owner approves the
// ticket: how the work is delivered in a repository whose origin is not on GitHub, or that has none.
export interface LocalMerge {
  branch: string;
  base: string; // the default branch it goes into: main
  approved: boolean;
  blocker: string | null; // why the last try did not merge it
  fixingSince: string | null; // when an agent was told of that blocker
  mergedAt: string | null;
  mergeCommit: string | null; // null until merged, and when the default branch had all of it already
}

// What a reference to a ticket shows on hover. Asked by a former id, it answers with the current one.
export type TicketBrief = Pick<Ticket, 'id' | 'type' | 'status' | 'priority' | 'title'>;

// unknown: not read from GitHub yet.
export const PR_STATES = ['unknown', 'open', 'draft', 'merged', 'closed'] as const;
export type PrState = (typeof PR_STATES)[number];
export type PrReadState = Exclude<PrState, 'unknown'>; // what GitHub says it is

export type PrChecks = 'none' | 'pending' | 'passing' | 'failing'; // none: the PR has no CI
export type PrReview = 'none' | 'approved' | 'changes_requested' | 'review_required';
export type PrMergeable = 'unknown' | 'mergeable' | 'conflicting';

// A GitHub pull request linked to one or several tickets, as the server last read it with `gh`.
export interface PullRequest {
  url: string; // https://github.com/<owner>/<repo>/pull/<number>
  number: number;
  title: string; // empty until GitHub was read
  state: PrState;
  checks: PrChecks;
  review: PrReview;
  mergeable: PrMergeable;
  links: PrLink[]; // every ticket it is linked to
  mergeBlocker: string | null; // why Stripbay could not merge it though all its tickets are approved
  fixingSince: string | null; // when an agent said it is fixing that blocker, null again once it changes
  ciFixingSince: string | null; // when an agent said it is fixing the red CI, null again once it is not red anymore
  refreshedAt: string | null;
  refreshError: string | null; // why the last read failed: the state above may be out of date
}

// Any pull request, linked to a ticket or not, as GitHub describes it right now: what its link shows on hover.
export interface PrBrief {
  url: string;
  repo: string; // <owner>/<repo>
  number: number;
  title: string;
  state: PrReadState;
  checks: PrChecks;
  review: PrReview;
  mergeable: PrMergeable;
  author: string;
  createdAt: string;
  closedAt: string | null; // when it was merged or closed
  additions: number;
  deletions: number;
}

// A check that failed on the last commit of a pull request.
export interface PrCheck {
  name: string;
  url: string | null; // its page on the CI, when it has one
}

export type PrVerdict = 'approved' | 'changes_requested' | 'commented';

// What someone wrote on a pull request: a review, or a comment of the conversation. The comments a review
// leaves on lines of code are in the threads.
export interface PrFeedback {
  id: string; // GitHub's own, never reused
  url: string;
  author: string;
  verdict: PrVerdict | null; // of a review, null for a comment of the conversation
  body: string; // may be empty
}

// A review thread on a pull request: a comment on a line of code and its replies, until someone resolves it.
export interface PrThread {
  id: string; // GitHub's own, never reused
  path: string;
  line: number | null; // null once the code it was written on changed
  resolved: boolean;
  comments: PrThreadComment[]; // oldest first
}

export interface PrThreadComment {
  author: string;
  bot: boolean; // written by an app (Copilot): nobody reads a reply to it
  body: string;
  reviewId: string | null; // PrFeedback.id of the review it came with
}

// A review thread as Stripbay keeps it.
export interface ReviewThread extends PrThread {
  ref: string; // what agents call it by: "t41"
  prUrl: string;
}

export interface PrLink {
  ticketId: string;
  approved: boolean; // the owner approved the ticket with this PR linked
}

export interface TicketEvent {
  id: number;
  ticketId: string;
  kind: EventKind;
  author: Author;
  title: string;
  body: string; // markdown, may be empty
  sessionId: string | null;
  artifacts: Artifact[];
  createdAt: string;
  handled: RequestEnd | null; // of a request: how it ended, null while it calls for the owner
  denied: DeniedCall | null; // of a request Stripbay made for the agent: the call auto mode refused it
  aside: Aside | null; // of a side question of the owner: what a copy of the agent's session answered
}

// What became of a side question (asides.ts): the event holds the owner's words, as a comment does.
export interface Aside {
  sessionId: string; // the session whose conversation answers
  answer: string | null; // markdown, null until it came
  error: string | null; // why none came, null otherwise
  asking: boolean; // the answer is on its way
  follows: number | null; // the side question that opened its thread, which it follows up on: null on that one
}

// Body of POST /api/tickets/:id/asides and /api/asides/:id/follow-ups: the question, written as a comment is.
export interface NewAside {
  title: string; // its first line
  body?: string; // the rest, markdown
}

// What a reference to an event (e2651) shows on hover.
export type EventBrief = Pick<TicketEvent, 'id' | 'ticketId' | 'kind' | 'author' | 'title' | 'createdAt'>;

// A tool call the auto mode of Claude Code refused to an agent, and what the owner said of it.
export interface DeniedCall {
  tool: string; // Bash, Write, mcp__...
  action: string; // what tells the call apart: the command of Bash, the JSON input of any other tool
  allowed: boolean | null; // the owner's verdict, null while he gave none
  explanation: CallExplanation | null; // what a language model says of the call, null without one
  explaining: boolean; // the explanation is on its way
}

// A denied call told to the owner by a language model that read it, so he knows what he allows (explain.ts).
export interface CallExplanation {
  summary: string; // what the call does, in one plain sentence
  purpose: string; // why the agent makes it now, empty when its last messages do not tell
  risk: string; // what it changes that is hard to undo or reaches outside the machine, empty when nothing
  steps: CallStep[]; // a call that chains several actions, taken apart; empty for a simple one
}

export interface CallStep {
  code: string; // the part of the call, as written
  does: string;
}

// What the owner says of a denied call: allowed, its session makes it again and it goes through.
export const REQUEST_VERDICTS = ['allowed', 'refused'] as const;
export type RequestVerdict = (typeof REQUEST_VERDICTS)[number];

// The end of a request: the owner did what it asked or said why not, or the agent no longer needs him.
export interface RequestEnd {
  at: string;
  by: Author;
}

// An artifact always belongs to one event, so it is tied to a step of the work.
export interface Artifact {
  id: number;
  eventId: number;
  ticketId: string;
  kind: ArtifactKind;
  name: string; // original file name, or the link label
  caption: string;
  url: string; // "/artifacts/<ticketId>/<file>" for stored files, the external URL for links
  mime: string | null;
  size: number | null; // bytes, null for links
  createdAt: string;
  pinId: number | null; // its copy on the page of its app, null while it is not pinned
  loop: Loop | null; // for a video shown as a GIF is, playing in a loop among the images (core/loop.ts)
}

// A video without sound, a few seconds long: its size in pixels, known before it loads.
export interface Loop {
  width: number;
  height: number;
}

// An artifact kept on the page of its app: a copy of its own, which outlives the ticket it came from.
export interface Pin {
  id: number;
  app: string;
  ticketId: string | null; // the ticket it came from, null once that ticket is deleted
  artifactId: number | null; // the artifact it copies, null once its ticket is deleted
  kind: ArtifactKind;
  name: string;
  caption: string;
  title: string | null; // the name the owner gave it on the page of its app, null to keep its own (pin-rules.ts)
  url: string; // "/pins/<app>/<file>" for stored files, the external URL for links
  mime: string | null;
  size: number | null;
  pinnedAt: string;
  loop: Loop | null; // as an artifact has it
}

// A Claude Code session that worked on a ticket. `claude --resume <sessionId>` from `cwd` resumes it.
export interface TicketSession {
  ticketId: string;
  sessionId: string;
  cwd: string;
  branch: string | null;
  name: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  seenEventId: number; // last event `stripbay claim` reported to the session: the owner's words up to it reached it
  listening: boolean; // the owner's words reach it as they come: its `stripbay claim` runs on the ticket (hearsOwner)
  claimed: boolean; // the ticket is in doing for this session
  claimedElsewhere: boolean; // another ticket is in doing for this session: what it does now is done there
  live: LiveState | null; // null when the session is not running anymore
}

export interface LiveState {
  pid: number;
  status: string; // as reported by Claude Code: "idle", "busy"...
  name: string | null;
  jobId: string | null; // a background session's id for `claude stop`, null for one in a terminal
  setup: AgentSetup | null; // null when its transcript does not tell
  context: number | null; // the tokens its context holds, null when its transcript does not tell
  apiError: ApiError | null; // what its last turn stopped on, null while it works or when that turn ended well
}

// What a running session thinks with, as its last answer recorded it.
export interface AgentSetup {
  model: string; // the API id, "claude-opus-5-6"
  effort: string | null; // "low" to "max", null for a model without effort levels
}

// An error of the Claude API that ended a turn of a session: an outage, a login that expired, a usage limit.
// The session does nothing from then on, its `stripbay claim` started again or not, until it is told to go on.
export interface ApiError {
  message: string; // as Claude Code showed it: "API Error: 403 ..."
  at: string;
}

// A step of a session's conversation, read from its Claude Code transcript.
export type ConversationEntry = ConversationPrompt | ConversationReply | ConversationTool | ConversationNotice;

// What the agent was asked: the launch prompt, or what the owner typed.
export interface ConversationPrompt {
  kind: 'prompt';
  at: string;
  text: string;
}

// What the agent wrote, in markdown.
export interface ConversationReply {
  kind: 'reply';
  at: string;
  text: string;
}

// A tool the agent called, with the start of its input and output.
export interface ConversationTool {
  kind: 'tool';
  at: string;
  name: string;
  summary: string; // one line: the description of a command, a path, a pattern...
  input: string;
  output: string | null; // null while the tool runs
  error: boolean;
}

// Something that happened to the session: an event that woke it up, a compaction of its context.
export interface ConversationNotice {
  kind: 'notice';
  at: string;
  text: string;
}

// What the owner has on screen as he writes to the agent of the chat: the page, and what it is about.
export type ChatView =
  | { page: 'overview' | 'agents' | 'journal' | 'settings' }
  | { page: 'app'; app: string } // App.key
  | { page: 'ticket'; ticketId: string };

export const CHAT_PAGES = ['overview', 'agents', 'journal', 'settings', 'app', 'ticket'] as const;
export type ChatPage = (typeof CHAT_PAGES)[number];

// A step of the conversation with the agent of the chat, read from its Claude Code transcript like any other.
export type ChatEntry = ChatPrompt | ConversationReply | ConversationTool | ConversationNotice;

// What the owner wrote to the agent of the chat, with what Stripbay told it of where he was.
export interface ChatPrompt {
  kind: 'prompt';
  at: string;
  text: string;
  about: string | null; // what he had on screen, in a word: "STORM-69", "STORM", "Overview". Null when he sent none
  files: string[]; // what he attached, by the name GET /api/chat/files/<name> serves
}

// GET /api/chat: the conversation with the agent of the chat. The turn the agent works on is not in `entries`:
// it comes whole, then step by step, from GET /api/chat/stream.
export interface ChatState {
  enabled: boolean; // false when this server runs no agent
  sessionId: string | null; // the conversation shown, that the next message continues. Null: it opens a new one
  entries: ChatEntry[];
  busy: boolean; // the agent works on a turn
  error: string | null; // what its last turn failed on, until the next message
  agent: AgentLaunch; // what the next turn runs on
}

// A conversation of the chat, as GET /api/chat/conversations lists them to be picked up again.
export interface ChatConversation {
  sessionId: string;
  text: string; // the start of the owner's first message
  about: string | null; // what he had on screen as he wrote it, as on ChatPrompt
  pages: string[]; // what he had on screen at each of its messages, each once
  lastAt: string; // its last message, the end of its last turn, or when he picked it up again
}

// What GET /api/chat/stream sends of the turn the agent works on, as server-sent `data:` lines.
// turn: the turn so far, the prompt of the owner first. entry: a new step. text: more of the reply being written,
// its last step. result: what the tool at `index` in the turn returned. end: the turn is over, and the
// conversation holds it.
export type ChatEvent =
  | { type: 'turn'; entries: ChatEntry[] }
  | { type: 'entry'; entry: ChatEntry }
  | { type: 'text'; text: string }
  | { type: 'result'; index: number; output: string; error: boolean }
  | { type: 'end' };

// What a running session does now, read from the end of its transcript: the ticker at the bottom of a timeline.
export interface SessionActivity {
  status: string; // as on LiveState
  apiError: ApiError | null; // as on LiveState
  steps: AgentStep[]; // its last steps, oldest first
  said: AgentWords | null; // the last words it wrote in its conversation, null when its transcript holds none
  turn: AgentTurn; // its latest turn
  shells: BackgroundShell[]; // the commands it left running in the background, oldest first; only read while it sits
}

// What an agent wrote in its conversation between two tools, or to end a turn: where it is, in its own words.
export interface AgentWords {
  text: string; // markdown
  at: string;
}

// A command a session runs in the background: it sits meanwhile, and wakes up when the command ends.
export interface BackgroundShell {
  id: string; // the tool call that started it, as AgentStep.id
  label: string; // the description of the command, else its first line
  at: string; // when it started
}

// A turn of a session: from the prompt or the notification that woke it up, until it rests.
export interface AgentTurn {
  startedAt: string | null; // null when it began before the steps read, which are all its own then
  endedAt: string | null; // null while it runs, or when it was cut short
}

// A tool the agent called, or a thought that took it a while.
export interface AgentStep {
  id: string;
  kind: AgentStepKind;
  label: string; // the description of a command, else the tool and what it is about: "Read src/chart.ts", or "Thought"
  at: string;
  endedAt: string | null; // null while it runs
  error: boolean;
}

export type AgentStepKind = 'command' | 'read' | 'edit' | 'search' | 'web' | 'agent' | 'thought' | 'tool';

export interface ActivityItem extends TicketEvent {
  ticketTitle: string;
  app: string;
}

// A Claude Code session currently running on this machine, with the tickets it worked on.
export interface LiveSession {
  sessionId: string;
  pid: number;
  cwd: string;
  name: string | null;
  status: string;
  jobId: string | null; // as on LiveState
  setup: AgentSetup | null; // as on LiveState
  context: number | null; // as on LiveState
  apiError: ApiError | null; // as on LiveState
  startedAt: string; // when its process started: a background command of a process before it is gone
  updatedAt: string;
  ticketIds: string[];
}

// A Claude Code session Stripbay knows: it runs on this machine, or it worked on tickets (GET /api/agents).
export interface Agent {
  sessionId: string;
  name: string | null;
  cwd: string;
  app: string | null; // App.key of its first ticket, else of the folder it runs in; null when no app has it
  branch: string | null; // as it last told Stripbay, null for a session no ticket knows
  live: LiveState | null; // null when it is not running anymore
  launched: boolean; // Stripbay started it, from a ticket
  activeAt: string; // when it was last seen: its session file changed, or it ran a stripbay command
  tickets: AgentTicket[]; // the open ones first, then the one it wrote on last
  lastEntry: AgentEntry | null; // the last journal entry it wrote
}

// A ticket a session worked on, as the session stands on it.
export interface AgentTicket {
  id: string;
  app: string; // App.key
  title: string;
  status: TicketStatus;
  claimed: boolean; // as on TicketSession
  listening: boolean; // as on TicketSession
  prs: PullRequest[];
}

export type AgentEntry = Pick<TicketEvent, 'ticketId' | 'kind' | 'title' | 'createdAt'>;

// The services that turn dictation into text, each on an API key of its own.
export const VOICE_PROVIDERS = ['mistral', 'openai'] as const;
export type VoiceProvider = (typeof VOICE_PROVIDERS)[number];

export const VOICE_PROVIDER_NAMES: Record<VoiceProvider, string> = { mistral: 'Mistral', openai: 'OpenAI' };

// The models that turn dictation into text, Mistral's lightest first, then OpenAI's. As for agents, the owner chooses
// one without its version: the transcriber knows which one runs (llm/transcriber.ts).
export const VOICE_MODELS = ['voxtral-mini', 'voxtral-small', 'gpt-transcribe'] as const;
export type VoiceModel = (typeof VOICE_MODELS)[number];

// Who runs each model, so whose key a dictation needs.
export const VOICE_MODEL_PROVIDERS: Record<VoiceModel, VoiceProvider> = {
  'voxtral-mini': 'mistral',
  'voxtral-small': 'mistral',
  'gpt-transcribe': 'openai',
};

// Voice dictation as the Settings page shows it (GET /api/settings/voice). The keys themselves never leave the server.
export interface VoiceSettings {
  model: VoiceModel;
  keyHints: Record<VoiceProvider, string | null>; // the last characters of each API key, null without one
  keywords: string[]; // the owner's own terms to spell right, sent before the names of the apps and their tags
}

// Body of PATCH /api/settings/voice: what is left out stays as it is, a null key removes it.
export interface VoicePatch {
  model?: VoiceModel;
  apiKeys?: Partial<Record<VoiceProvider, string | null>>;
  keywords?: string[]; // the whole list, in place of the one kept
}

// The terminals Stripbay opens a session in, the one it prefers first: a terminal installed besides Terminal is the
// one its owner uses.
export const TERMINAL_APPS = ['ghostty', 'terminal'] as const;
export type TerminalApp = (typeof TERMINAL_APPS)[number];

export const TERMINAL_APP_NAMES: Record<TerminalApp, string> = { ghostty: 'Ghostty', terminal: 'Terminal' };

// The terminal a session opens in as the Settings page shows it (GET /api/settings/terminal).
export interface TerminalSettings {
  chosen: TerminalApp | null; // the one chosen, else the first installed; null when Stripbay can open none here
  installed: TerminalApp[]; // those of this machine Stripbay can open
}

// Body of PATCH /api/settings/terminal.
export interface TerminalPatch {
  chosen: TerminalApp;
}

// Whether Stripbay.app opens at login, as the app tells it.
// approval: macOS waits for the owner to allow it, in System Settings → General → Login Items.
export type LoginState = 'on' | 'approval' | 'off';

// The Open at login switch of the Settings page (GET /api/settings/login).
export interface LoginSettings {
  state: LoginState | null; // null when this machine has no Stripbay.app, or one built before it could tell
}

// Body of PATCH /api/settings/login.
export interface LoginPatch {
  on: boolean;
}

// What Stripbay runs, as the Settings page tells it (GET /api/about), and how it is kept up to date. git: the server
// follows origin/main by itself (/api/update). sparkle: its Stripbay.app updates itself, from the menu bar or the
// window. null: nothing updates it, as a server run from a worktree.
export interface About {
  version: string; // of package.json
  build: string; // CFBundleVersion of its Stripbay.app
  commit: string | null; // the one in service, short; null from sources that follow no branch
  updates: 'git' | 'sparkle' | null;
}

// A version of Stripbay.app newer than the one that runs, out on the feed Sparkle updates it from, which the sidebar
// announces (GET /api/new-version).
export interface NewVersion {
  version: string; // 1.4.0
}

// Where the server stands with origin/main, which it follows by itself (GET /api/update).
// blocked: an update waits on the main checkout (wrong branch, uncommitted changes).
// failed: a commit could not be brought into service, the previous version still runs.
export interface UpdateStatus {
  state: 'current' | 'updating' | 'blocked' | 'failed';
  message: string; // why it is blocked or failed, empty otherwise
  commit: string; // the commit in service, empty until the first check
  checkedAt: string | null;
}

// approved: review → done, left out when it says nothing and Stripbay has a pull request to merge for it, or
// review → doing with the owner's words for the agent to follow up on.
// sent back: review → todo, or → doing with a comment. answered: blocked → todo with a comment.
// handled: the owner ended a request of the agent, with or without words.
// requested: Stripbay made a request for the agent, of a call auto mode refused it.
// allowed / refused: the owner's verdict on such a call.
// dropped: any → dropped. status: any other status change. comment: the owner's words alone.
// merged / merge blocked: what Stripbay did with a pull request of an approved ticket.
// ci failed / conflict / feedback: what Stripbay read on GitHub about a pull request of the ticket.
export type OwnerActionKind =
  | 'approved'
  | 'sent back'
  | 'answered'
  | 'handled'
  | 'requested'
  | RequestVerdict
  | 'dropped'
  | 'status'
  | 'comment'
  | PrEventKind;

// What Stripbay journals about a pull request, on its tickets.
export type PrEventKind = 'merged' | 'merge blocked' | 'ci failed' | 'conflict' | 'feedback';

export interface OwnerAction {
  ticketId: string;
  kind: OwnerActionKind;
  change: StatusChange | null; // null for a comment alone
  comment: TicketEvent | null; // the owner's comment, alone or written just before the status change or the handling
  // Note of the status change (`stripbay status --note`), title of the request handled, or what Stripbay journaled:
  // may be empty.
  note: string;
  journaled: TicketEvent | null; // the event of an action of Stripbay's own, with what was written and its files
}

export interface StatusChange {
  from: TicketStatus;
  to: TicketStatus;
  // The owner approved the work with it, to doing: its agent follows up on his comment. Done says it by itself.
  approved: boolean;
  // The owner closed the ticket, to done, without approving its pull requests still open: nobody merges them.
  prsLeftOpen: boolean;
}

// What the owner did on a ticket, as the page of its app reminds him (owner-moves.ts). created: he wrote it.
// approved, sent back, answered, dropped, status: as an OwnerActionKind. commented: his words alone.
// asked: a side question to its agent. handled / allowed / refused: he ended a request of its agent.
// waiting / took back: he set it aside as waiting on someone else, or took it back.
// launched / resumed / stopped / agent deleted: what he did with its agent.
// scheduled / unscheduled: its start at a set time. moved: he brought it from another app. deleted: it is gone.
export type OwnerMoveKind =
  | 'created'
  | 'approved'
  | 'sent back'
  | 'answered'
  | 'dropped'
  | 'status'
  | 'commented'
  | 'asked'
  | 'handled'
  | RequestVerdict
  | 'waiting'
  | 'took back'
  | 'launched'
  | 'resumed'
  | 'stopped'
  | 'agent deleted'
  | 'scheduled'
  | 'unscheduled'
  | 'moved'
  | 'reset'
  | 'deleted';

// One thing the owner did on a ticket: one gesture, whatever the events it wrote.
export interface OwnerMove {
  kind: OwnerMoveKind;
  ticketId: string;
  ticketTitle: string;
  eventId: number | null; // the entry of its timeline that tells it, his words when he wrote some: null once deleted
  change: StatusChange | null; // the change of status he made with it
  words: string; // what he wrote with it, cut short: empty when he wrote nothing
  // What the kind leaves untold, may be empty: what the ticket waits for, the request he ended, the agent he
  // launched, when it starts, where it was moved from.
  about: string;
  at: string;
}

// Stripbay's own journal: what it does in the background, and the problems it meets on the way.
// server: the server itself (start, internal errors). update: following origin/main. prs: reading, merging
// and closing pull requests, and merging branches on this machine where there is no GitHub. checkouts: the
// apps' checkouts, made a repository before a first agent, pulled after a merge. tidy: worktrees and branches
// removed once their pull request or merge is over. agents: launching, resuming, stopping. cleanup: finished
// sessions removed from Claude Code. notify: notifications sent. rewrite: new tickets rewritten by a model. conclude:
// the conclusions of closed tickets written by a model. backup: the daily snapshot of the database. usage: reading
// how much of the owner's Claude plan is used.
export const JOURNAL_SOURCES = [
  'server',
  'update',
  'prs',
  'checkouts',
  'tidy',
  'agents',
  'cleanup',
  'notify',
  'rewrite',
  'explain',
  'conclude',
  'backup',
  'usage',
  'doctor',
] as const;
export type JournalSource = (typeof JOURNAL_SOURCES)[number];

// action: something Stripbay did. problem: something it could not do, or found broken.
export const JOURNAL_KINDS = ['action', 'problem'] as const;
export type JournalKind = (typeof JOURNAL_KINDS)[number];

export interface JournalEntry {
  id: number;
  source: JournalSource;
  kind: JournalKind;
  title: string;
  detail: string; // what the tools said, empty when there is nothing more than the title
  ticketId: string | null;
  ticketTitle: string | null;
  count: number; // how many times in a row it happened, from firstAt to at
  firstAt: string;
  at: string;
}

// A piece of work the server repeats on its own, as the Journal page lists it.
export interface BackgroundLoop {
  name: string;
  everyMs: number;
  lastRunAt: string | null; // null until its first run is over
  state: string; // what it found on its last run, may be empty
}

export interface JournalPage {
  entries: JournalEntry[];
  loops: BackgroundLoop[];
}

// Whether Claude Code is logged in. out: it has no login, or one that expired or that Claude refused.
export type ClaudeLogin = 'in' | 'out';

// How much of the owner's Claude subscription is used, as Claude Code reports it: the limits of the plan, each
// over a window of time that resets when it ends.
export interface ClaudeUsage {
  plan: string | null; // 'pro', 'max', 'team', 'enterprise'
  windows: UsageWindow[]; // the 5-hour one when the plan has it, the week, then the weekly limits of single models
}

export interface UsageWindow {
  name: string; // "5-hour", "Week", or the model the limit is for ("Fable")
  usedPercent: number; // 0 to 100
  startsAt: string | null; // ISO, with resetsAt: null when Claude Code does not say when the window resets
  resetsAt: string | null;
}

// What Stripbay found of the machine it runs on: one check per thing it needs, in a fixed order. A check whose
// prerequisite failed is left out (no version of a Claude Code that is not installed).
export interface DoctorReport {
  checks: DoctorCheck[];
  checkedAt: string;
}

export interface DoctorCheck {
  id: DoctorCheckId;
  name: string; // what is checked, as the owner knows it: "Claude Code", "GitHub CLI"
  state: CheckState;
  message: string; // what was found: a version, a path, or what is wrong
  fix: string | null; // the shell command that repairs it, null when nothing is wrong or no command does
}

// blocking: Stripbay cannot work without it. warning: Stripbay works, its agents stumble. info: optional, and absent.
export type CheckState = 'ok' | 'blocking' | 'warning' | 'info';

export type DoctorCheckId =
  | 'git'
  | 'claude'
  | 'claude-version'
  | 'claude-login'
  | 'gh'
  | 'skill'
  | 'stripbay-path'
  | 'service'
  | 'port'
  | 'browser'
  | 'ffmpeg';
