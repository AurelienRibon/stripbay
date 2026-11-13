import type {
  ActivityItem,
  Agent,
  AgentLaunch,
  App,
  AppPatch,
  AppWithCounts,
  ConversationEntry,
  LiveSession,
  NewApp,
  NewTicket,
  TicketDetail,
  TicketEvent,
  TicketPatch,
  TicketStatus,
  TicketSummary,
  UpdateStatus,
} from '../../../src/core/types';

// Typed calls to the docket HTTP API. Errors carry the server's message.

export interface TicketQuery {
  app?: string;
  statuses?: TicketStatus[];
  search?: string;
  mergeBlocked?: boolean; // approved, with a pull request Docket could not merge and no agent is fixing
}

export type NewEntry = Pick<TicketEvent, 'kind' | 'title' | 'body'>;

export class ApiError extends Error {
  readonly status: number | null; // null when the server could not be reached

  constructor(message: string, status: number | null) {
    super(message);
    this.status = status;
  }
}

export function fetchApps(): Promise<AppWithCounts[]> {
  return request('GET', '/api/apps');
}

export function createApp(input: NewApp): Promise<App> {
  return request('POST', '/api/apps', JSON.stringify(input));
}

export function updateApp(key: string, patch: AppPatch): Promise<App> {
  return request('PATCH', `/api/apps/${encodeURIComponent(key)}`, JSON.stringify(patch));
}

export function deleteApp(key: string): Promise<{ ok: boolean }> {
  return request('DELETE', `/api/apps/${encodeURIComponent(key)}`);
}

export function fetchTickets(query: TicketQuery): Promise<TicketSummary[]> {
  const params = new URLSearchParams();
  if (query.app) params.set('app', query.app);
  if (query.statuses?.length) params.set('status', query.statuses.join(','));
  if (query.search) params.set('q', query.search);
  if (query.mergeBlocked) params.set('merge', 'blocked');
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

export function resumeAgent(id: string, sessionId: string): Promise<TicketDetail> {
  return request('POST', `${ticketPath(id)}/sessions/${encodeURIComponent(sessionId)}/resume`);
}

export function stopAgent(id: string, sessionId: string): Promise<TicketDetail> {
  return request('POST', `${ticketPath(id)}/sessions/${encodeURIComponent(sessionId)}/stop`);
}

// The setups the owner launches agents with most, for one-click presets.
export function fetchAgentPresets(): Promise<AgentLaunch[]> {
  return request('GET', '/api/agent-presets');
}

export function fetchTicket(id: string): Promise<TicketDetail> {
  return request('GET', ticketPath(id));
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

// Null when the server does not follow its main branch (a development server).
export function fetchUpdateStatus(): Promise<UpdateStatus | null> {
  return request('GET', '/api/update');
}

// `rewrite`: the ticket was typed in a hurry, the server turns it into a title and a description shortly
// after it is created, and picks the type and priority left out. `files` (pasted screenshots) are kept
// with the ticket.
export function createTicket(
  input: NewTicket,
  options: { rewrite?: boolean; files?: File[] } = {},
): Promise<TicketDetail> {
  return request('POST', `/api/tickets${options.rewrite ? '?rewrite=1' : ''}`, ticketBody(input, options.files ?? []));
}

export function updateTicket(id: string, patch: TicketPatch): Promise<TicketDetail> {
  return request('PATCH', ticketPath(id), JSON.stringify(patch));
}

export function deleteTicket(id: string): Promise<{ ok: boolean }> {
  return request('DELETE', ticketPath(id));
}

// Always multipart, so the same call carries pasted images or nothing.
export function addEntry(id: string, entry: NewEntry, files: File[] = []): Promise<TicketEvent> {
  const form = new FormData();
  form.set('kind', entry.kind);
  form.set('title', entry.title);
  form.set('body', entry.body);
  for (const file of files) form.append('files', file);
  return request('POST', `${ticketPath(id)}/events`, form);
}

// A request that hangs (server stuck, browser out of connections) fails instead of spinning forever.
const TIMEOUT_MS = 20_000;

async function request<T>(method: string, path: string, body?: string | FormData): Promise<T> {
  const headers: HeadersInit = typeof body === 'string' ? { 'Content-Type': 'application/json' } : {};
  let response: Response;
  try {
    response = await fetch(path, { method, body, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ApiError('The docket server did not answer in time.', null);
    }
    throw new ApiError('The docket server is not reachable. Is `docket serve` running?', null);
  }
  if (!response.ok) throw new ApiError(await errorMessage(response), response.status);
  return response.json();
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const data: unknown = await response.json();
    if (typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string') {
      return data.error;
    }
  } catch {
    // not JSON: fall through to the status line
  }
  return `${response.status} ${response.statusText}`;
}

// JSON alone, or a form carrying it with the files.
function ticketBody(input: NewTicket, files: File[]): string | FormData {
  if (!files.length) return JSON.stringify(input);
  const form = new FormData();
  form.set('ticket', JSON.stringify(input));
  for (const file of files) form.append('files', file);
  return form;
}

function ticketPath(id: string): string {
  return `/api/tickets/${encodeURIComponent(id)}`;
}
