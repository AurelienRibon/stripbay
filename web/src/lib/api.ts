import type {
  About,
  ActivityItem,
  Agent,
  AgentLaunch,
  App,
  AppPatch,
  ChatConversation,
  ChatPrompt,
  ChatState,
  ChatView,
  ClaudeLogin,
  ClaudeUsage,
  ConversationEntry,
  DoctorReport,
  EventBrief,
  JournalPage,
  ListedApp,
  LiveSession,
  LoginPatch,
  LoginSettings,
  NewApp,
  NewAside,
  NewTicket,
  NewVersion,
  OwnerMove,
  Pin,
  PrBrief,
  RequestVerdict,
  SessionActivity,
  TerminalApp,
  TerminalPatch,
  TerminalSettings,
  TicketBrief,
  TicketDetail,
  TicketEvent,
  TicketMove,
  TicketPatch,
  TicketSchedule,
  TicketStatus,
  TicketSummary,
  UpdateStatus,
  VoicePatch,
  VoiceSettings,
  WaitingInput,
} from '../../../src/core/types';
import type { Helper, HelperSetups } from '../../../src/core/helper-rules';
import type { TintSettings } from '../../../src/core/tint-rules';
import type { UiSettings } from '../../../src/core/ui-settings-rules';
import { ApiError } from './api-error';
import { recordingName } from './dictation';

// Typed calls to the stripbay HTTP API. Errors carry the server's message.

export interface TicketQuery {
  app?: string;
  statuses?: TicketStatus[];
  search?: string;
  mergeBlocked?: boolean; // approved, with a pull request Stripbay could not merge and no agent is fixing
  requesting?: boolean; // with a request of its agent still calling for the owner
  closedSince?: string; // closed at that time (ISO) or later
}

export type NewEntry = Pick<TicketEvent, 'kind' | 'title' | 'body'>;

export function fetchApps(): Promise<ListedApp[]> {
  return request('GET', '/api/apps');
}

export function createApp(input: NewApp): Promise<App> {
  return request('POST', '/api/apps', JSON.stringify(input));
}

export function updateApp(key: string, patch: AppPatch): Promise<App> {
  return request('PATCH', `/api/apps/${encodeURIComponent(key)}`, JSON.stringify(patch));
}

// Opens a terminal where Claude Code asks whether the folder of the app is trusted. Waits as openTerminal does.
export function openToTrust(key: string): Promise<{ opened: TerminalApp }> {
  return request('POST', `/api/apps/${encodeURIComponent(key)}/trust`, undefined, OPEN_TERMINAL_TIMEOUT_MS);
}

export function deleteApp(key: string): Promise<{ ok: boolean }> {
  return request('DELETE', `/api/apps/${encodeURIComponent(key)}`);
}

// Null when the server does not know.
export function fetchClaudeLogin(): Promise<ClaudeLogin | null> {
  return request('GET', '/api/claude-login');
}

// Opens a terminal on the login of Claude Code. Waits as openTerminal does.
export function openToLogIn(): Promise<{ opened: TerminalApp }> {
  return request('POST', '/api/claude-login', undefined, OPEN_TERMINAL_TIMEOUT_MS);
}

export function fetchTickets(query: TicketQuery): Promise<TicketSummary[]> {
  const params = new URLSearchParams();
  if (query.app) params.set('app', query.app);
  if (query.statuses?.length) params.set('status', query.statuses.join(','));
  if (query.search) params.set('q', query.search);
  if (query.mergeBlocked) params.set('merge', 'blocked');
  if (query.requesting) params.set('requests', 'open');
  if (query.closedSince) params.set('closed-since', query.closedSince);
  return request('GET', `/api/tickets?${params}`);
}

// Has the server read the ticket's pull requests on GitHub again, and merge what is ready.
export function refreshPrs(id: string): Promise<TicketDetail> {
  return request('POST', `${ticketPath(id)}/prs/refresh`);
}

// Starts a Claude Code agent on the ticket, in the background, and claims the ticket for it.
export function launchAgent(id: string, options: AgentLaunch): Promise<TicketDetail> {
  return request('POST', `${ticketPath(id)}/agent`, JSON.stringify(options));
}

// Stops a background session that works on the ticket. The ticket it held goes back to todo.
export function fetchConversation(id: string, sessionId: string): Promise<ConversationEntry[]> {
  return request('GET', `${ticketPath(id)}/sessions/${encodeURIComponent(sessionId)}/conversation`);
}

// What the session does now: its status and last steps. Null once it is not running anymore.
export function fetchSessionActivity(id: string, sessionId: string): Promise<SessionActivity | null> {
  return request('GET', `${ticketPath(id)}/sessions/${encodeURIComponent(sessionId)}/activity`);
}

export function resumeAgent(id: string, sessionId: string): Promise<TicketDetail> {
  return request('POST', `${ticketPath(id)}/sessions/${encodeURIComponent(sessionId)}/resume`);
}

export function stopAgent(id: string, sessionId: string): Promise<TicketDetail> {
  return request('POST', `${ticketPath(id)}/sessions/${encodeURIComponent(sessionId)}/stop`);
}

// Waits while macOS asks the owner, the first time, to let Stripbay control the terminal.
export function openTerminal(id: string, sessionId: string): Promise<{ opened: TerminalApp }> {
  const path = `${ticketPath(id)}/sessions/${encodeURIComponent(sessionId)}/terminal`;
  return request('POST', path, undefined, OPEN_TERMINAL_TIMEOUT_MS);
}

export function deleteAgent(id: string, sessionId: string): Promise<TicketDetail> {
  return request('DELETE', `${ticketPath(id)}/sessions/${encodeURIComponent(sessionId)}`);
}

// Stripbay launches the agent on the ticket by itself, at that time.
export function scheduleTicket(id: string, schedule: TicketSchedule): Promise<TicketDetail> {
  return request('PUT', `${ticketPath(id)}/schedule`, JSON.stringify(schedule));
}

export function unscheduleTicket(id: string): Promise<TicketDetail> {
  return request('DELETE', `${ticketPath(id)}/schedule`);
}

// The agent the CLI launches or schedules on a ticket when it names none, chosen in Settings.
export function fetchCliAgent(): Promise<AgentLaunch> {
  return request('GET', '/api/settings/cli-agent');
}

export function updateCliAgent(agent: AgentLaunch): Promise<AgentLaunch> {
  return request('PUT', '/api/settings/cli-agent', JSON.stringify(agent));
}

// The model and the effort of each helper, the questions Stripbay asks a model by itself, chosen in Settings.
export function fetchHelperSetups(): Promise<HelperSetups> {
  return request('GET', '/api/settings/helpers');
}

export function updateHelperSetup(helper: Helper, setup: AgentLaunch): Promise<HelperSetups> {
  return request('PUT', `/api/settings/helpers/${helper}`, JSON.stringify(setup));
}

// The setups one click away on the launcher, chosen in Settings.
export function fetchAgentPresets(): Promise<AgentLaunch[]> {
  return request('GET', '/api/settings/agent-presets');
}

export function updateAgentPresets(presets: AgentLaunch[]): Promise<AgentLaunch[]> {
  return request('PUT', '/api/settings/agent-presets', JSON.stringify(presets));
}

export function fetchTicket(id: string): Promise<TicketDetail> {
  return request('GET', ticketPath(id));
}

export function fetchTicketBrief(id: string): Promise<TicketBrief> {
  return request('GET', `${ticketPath(id)}/brief`);
}

// Every ticket of the app, newest first.
export function fetchAppBriefs(key: string): Promise<TicketBrief[]> {
  return request('GET', `/api/apps/${encodeURIComponent(key)}/briefs`);
}

// The artifacts kept on the page of the app, the latest first.
export function fetchPins(key: string): Promise<Pin[]> {
  return request('GET', `/api/apps/${encodeURIComponent(key)}/pins`);
}

// What the owner last did on the tickets of the app, the last one first: one move per ticket.
export function fetchOwnerMoves(key: string): Promise<OwnerMove[]> {
  return request('GET', `/api/apps/${encodeURIComponent(key)}/moves`);
}

// Copies the artifact to the page of its app, or returns its pin when it has one.
export function pinArtifact(artifactId: number): Promise<Pin> {
  return request('POST', `/api/artifacts/${artifactId}/pin`);
}

// Gives the pin a name of its own on the page of its app, or back its own one when the name is empty.
export function renamePin(pinId: number, title: string): Promise<Pin> {
  return request('PATCH', `/api/pins/${pinId}`, JSON.stringify({ title }));
}

// Deletes the pin and its copy, the original stays in its ticket.
export function unpin(pinId: number): Promise<{ ok: boolean }> {
  return request('DELETE', `/api/pins/${pinId}`);
}

// A file Stripbay keeps: the one of an artifact of a ticket, or the copy of a pin.
export type StoredFile = { artifact: number } | { pin: number };

// Shows the file in the Finder, selected in its folder.
export function revealFile(file: StoredFile): Promise<{ ok: boolean }> {
  const owner = 'pin' in file ? `/api/pins/${file.pin}` : `/api/artifacts/${file.artifact}`;
  return request('POST', `${owner}/reveal`);
}

export function fetchEventBrief(id: number): Promise<EventBrief> {
  return request('GET', `/api/events/${id}/brief`);
}

// Read from GitHub as it is asked: it takes a moment.
export function fetchPrBrief(url: string): Promise<PrBrief> {
  return request('GET', `/api/prs/brief?url=${encodeURIComponent(url)}`);
}

export function fetchActivity(limit: number): Promise<ActivityItem[]> {
  return request('GET', `/api/activity?limit=${limit}`);
}

export function fetchLiveSessions(): Promise<LiveSession[]> {
  return request('GET', '/api/live-sessions');
}

// Every running session, and those that ended lately or still hold a ticket.
export function fetchAgents(): Promise<Agent[]> {
  return request('GET', '/api/agents');
}

export function fetchJournal(): Promise<JournalPage> {
  return request('GET', '/api/journal');
}

// Null when the server does not follow its main branch (a development server).
export function fetchUpdateStatus(): Promise<UpdateStatus | null> {
  return request('GET', '/api/update');
}

// Checks origin/main now: answers once the check knows its outcome. Null as above.
export function checkUpdateNow(): Promise<UpdateStatus | null> {
  return request('POST', '/api/update');
}

export function fetchAbout(): Promise<About> {
  return request('GET', '/api/about');
}

// Null when there is none, and when the server watches no feed: only a Stripbay.app that updates itself does.
export function fetchNewVersion(): Promise<NewVersion | null> {
  return request('GET', '/api/new-version');
}

// Null until the server has read it, and when the Claude login has no plan limits.
export function fetchUsage(): Promise<ClaudeUsage | null> {
  return request('GET', '/api/usage');
}

// What the server found of the machine on its last check, null before its first one.
export function fetchDoctor(): Promise<DoctorReport | null> {
  return request('GET', '/api/doctor');
}

// Checks the machine again now: the owner just ran a fix.
export function checkMachineAgain(): Promise<DoctorReport | null> {
  return request('POST', '/api/doctor');
}

// The server turns the new ticket into a proper title and description shortly after it is created, and picks
// the type and priority left out. `files` (pasted screenshots) are kept with the ticket.
export function createTicket(input: NewTicket, files: File[] = []): Promise<TicketDetail> {
  return request('POST', '/api/tickets', ticketBody(input, files));
}

export function updateTicket(id: string, patch: TicketPatch): Promise<TicketDetail> {
  return request('PATCH', ticketPath(id), JSON.stringify(patch));
}

// Sets a ticket in review or blocked aside as waiting on someone else, or changes what it waits for.
export function setWaiting(id: string, reason: string): Promise<TicketDetail> {
  const input: WaitingInput = { reason };
  return request('PUT', `${ticketPath(id)}/waiting`, JSON.stringify(input));
}

// The ticket calls for the owner again.
export function stopWaiting(id: string): Promise<TicketDetail> {
  return request('DELETE', `${ticketPath(id)}/waiting`);
}

// Moves a ticket nobody worked on to another app, where it takes the next id.
export function moveTicket(id: string, app: string): Promise<TicketDetail> {
  const move: TicketMove = { app };
  return request('POST', `${ticketPath(id)}/move`, JSON.stringify(move));
}

// Starts the ticket over: its agents running in the background are stopped first.
export function resetTicket(id: string): Promise<TicketDetail> {
  return request('POST', `${ticketPath(id)}/reset`);
}

// `withAgents`: its agents running in the background are stopped and removed from Claude Code first.
export function deleteTicket(id: string, withAgents: boolean): Promise<{ ok: boolean }> {
  return request('DELETE', withAgents ? `${ticketPath(id)}?agents=remove` : ticketPath(id));
}

export function addEntry(id: string, entry: NewEntry, files: File[] = []): Promise<TicketEvent> {
  return request('POST', `${ticketPath(id)}/events`, entryForm(entry, files));
}

// Asks the agent of the ticket a side question: a copy of its session answers in the timeline, the agent itself is
// told nothing.
export function askAside(id: string, question: NewAside): Promise<TicketEvent> {
  return request('POST', `${ticketPath(id)}/asides`, JSON.stringify(question));
}

// Asks for the conclusion of a ticket closed as done: its first, or another try. A language model writes it shortly
// after.
export function askConclusion(id: string): Promise<TicketDetail> {
  return request('POST', `${ticketPath(id)}/conclusion`);
}

// Asks again a side question that got no answer.
export function askAsideAgain(eventId: number): Promise<TicketEvent> {
  return request('POST', `/api/asides/${eventId}/ask`);
}

// Follows up on the answer of a side question, in its thread: a copy of the same session answers.
export function followUpAside(eventId: number, question: NewAside): Promise<TicketEvent> {
  return request('POST', `/api/asides/${eventId}/follow-ups`, JSON.stringify(question));
}

// The owner did what an agent requested, or says why not. `entry`: the comment he leaves with it, null for none.
// `verdict`: what he says of the call auto mode refused, when the request is of one.
export function handleRequest(
  requestId: number,
  entry: NewEntry | null,
  files: File[] = [],
  verdict: RequestVerdict | null = null,
): Promise<TicketEvent> {
  const form = entryForm(entry ?? { kind: 'comment', title: '', body: '' }, files);
  return request('POST', `/api/requests/${requestId}/handle${verdict ? `?verdict=${verdict}` : ''}`, form);
}

export function fetchVoiceSettings(): Promise<VoiceSettings> {
  return request('GET', '/api/settings/voice');
}

export function updateVoiceSettings(patch: VoicePatch): Promise<VoiceSettings> {
  return request('PATCH', '/api/settings/voice', JSON.stringify(patch));
}

export function fetchTerminalSettings(): Promise<TerminalSettings> {
  return request('GET', '/api/settings/terminal');
}

export function updateTerminalSettings(patch: TerminalPatch): Promise<TerminalSettings> {
  return request('PATCH', '/api/settings/terminal', JSON.stringify(patch));
}

export function fetchTintSettings(): Promise<TintSettings> {
  return request('GET', '/api/settings/tint');
}

export function updateTintSettings(settings: TintSettings): Promise<TintSettings> {
  return request('PUT', '/api/settings/tint', JSON.stringify(settings));
}

export function fetchUiSettings(): Promise<UiSettings> {
  return request('GET', '/api/settings/ui');
}

export function updateUiSettings(patch: Partial<UiSettings>): Promise<UiSettings> {
  return request('PATCH', '/api/settings/ui', JSON.stringify(patch));
}

export function fetchLoginSettings(): Promise<LoginSettings> {
  return request('GET', '/api/settings/login');
}

export function updateLoginSettings(patch: LoginPatch): Promise<LoginSettings> {
  return request('PATCH', '/api/settings/login', JSON.stringify(patch));
}

// The server has the chosen model write the recording down: a long dictation takes longer than other requests.
export async function transcribe(audio: Blob): Promise<string> {
  const form = new FormData();
  form.set('audio', audio, recordingName(audio.type));
  const { text } = await request<{ text: string }>('POST', '/api/transcriptions', form, TRANSCRIBE_TIMEOUT_MS);
  return text;
}

// The conversation with the agent of the chat. The turn it works on comes from CHAT_STREAM.
export function fetchChat(): Promise<ChatState> {
  return request('GET', '/api/chat');
}

// Server-sent events, each a ChatEvent: the turn the agent works on, then its steps, until its end.
export const CHAT_STREAM = '/api/chat/stream';

export interface ChatMessage {
  text: string;
  view: ChatView | null; // what the owner has on screen, null to keep it from the agent
  selection: string; // the text he selected on the page
  files: File[];
}

// Starts a turn of the agent on the message, in the conversation shown (a new one for null). Resolves to the
// message as the conversation shows it.
export function sendChatMessage(message: ChatMessage, sessionId: string | null): Promise<ChatPrompt> {
  const form = new FormData();
  if (sessionId) form.set('sessionId', sessionId);
  form.set('text', message.text);
  form.set('selection', message.selection);
  if (message.view) form.set('view', JSON.stringify(message.view));
  for (const file of message.files) form.append('files', file);
  return request('POST', '/api/chat/messages', form);
}

// Interrupts the turn the agent works on.
export function stopChat(): Promise<ChatState> {
  return request('POST', '/api/chat/stop');
}

// Starts a new conversation: the agent forgets the one before.
export function startChatOver(): Promise<ChatState> {
  return request('DELETE', '/api/chat');
}

// The conversations of the chat, latest first.
export function fetchChatConversations(): Promise<ChatConversation[]> {
  return request('GET', '/api/chat/conversations');
}

// Picks a conversation up again: the chat shows it, and the next message continues it.
export function resumeChat(sessionId: string): Promise<ChatState> {
  return request('POST', '/api/chat/resume', JSON.stringify({ sessionId }));
}

export function updateChatAgent(agent: AgentLaunch): Promise<AgentLaunch> {
  return request('PUT', '/api/chat/agent', JSON.stringify(agent));
}

// Where a file attached to a message of the chat is served.
export function chatFileUrl(name: string): string {
  return `/api/chat/files/${encodeURIComponent(name)}`;
}

// A request that hangs (server stuck, browser out of connections) fails instead of spinning forever.
const TIMEOUT_MS = 20_000;
const TRANSCRIBE_TIMEOUT_MS = 90_000;
const OPEN_TERMINAL_TIMEOUT_MS = 70_000; // a little longer than the server gives the terminal

async function request<T>(method: string, path: string, body?: string | FormData, timeoutMs = TIMEOUT_MS): Promise<T> {
  const headers: HeadersInit = typeof body === 'string' ? { 'Content-Type': 'application/json' } : {};
  let response: Response;
  try {
    response = await fetch(path, { method, body, headers, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ApiError('The stripbay server did not answer in time.', null);
    }
    throw new ApiError('The stripbay server is not reachable. Is `stripbay serve` running?', null);
  }
  if (!response.ok) throw await failure(response);
  return response.json();
}

// The server's `{ error, journal? }`, or its status line when the answer is not that.
async function failure(response: Response): Promise<ApiError> {
  try {
    const data: unknown = await response.json();
    if (typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string') {
      const journal =
        'journal' in data && (typeof data.journal === 'number' || data.journal === null) ? data.journal : undefined;
      return new ApiError(data.error, response.status, journal);
    }
  } catch {
    // not JSON: fall through to the status line
  }
  return new ApiError(`${response.status} ${response.statusText}`, response.status);
}

// JSON alone, or a form carrying it with the files.
function ticketBody(input: NewTicket, files: File[]): string | FormData {
  if (!files.length) return JSON.stringify(input);
  const form = new FormData();
  form.set('ticket', JSON.stringify(input));
  for (const file of files) form.append('files', file);
  return form;
}

// Always multipart, so the same call carries pasted images or nothing.
function entryForm(entry: NewEntry, files: File[]): FormData {
  const form = new FormData();
  form.set('kind', entry.kind);
  form.set('title', entry.title);
  form.set('body', entry.body);
  for (const file of files) form.append('files', file);
  return form;
}

function ticketPath(id: string): string {
  return `/api/tickets/${encodeURIComponent(id)}`;
}
