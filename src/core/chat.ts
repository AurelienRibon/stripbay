import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { readAgentSetting, writeAgentSetting, type AgentSetting } from './agent-setting';
import { getApp } from './apps';
import type { ChatStep } from './chat-rules';
import { readConversation } from './conversation';
import type { Store } from './db';
import { DocketError } from './errors';
import type { LiveMap } from './live';
import { DEFAULT_EVENTS, formatTicketDetail } from './ticket-text';
import { getTicketDetail } from './tickets';
import type { AgentLaunch, ChatEntry, ChatPrompt, ChatView, ConversationEntry } from './types';

// The chat of the web UI: one conversation between the owner and an agent that is no ticket's, to act on Docket
// for him or to answer about it. It is a Claude Code session of its own, in <home>/chat: each message of the owner
// is a turn of it (claude/chat.ts), and the conversation is read back from its transcript, as those of the agents
// of the tickets are. Docket only remembers which session it is, until the owner starts over.

// Runs the turns of the chat's session.
export interface ChatAgent {
  // Starts a turn on the prompt, and tells each step of the agent as it happens.
  turn(request: ChatTurnRequest, tell: (step: ChatStep) => void): ChatTurn;
}

export interface ChatTurnRequest extends AgentLaunch {
  sessionId: string;
  started: boolean; // the session had a turn already: this one continues it
  home: string; // the data the agent works on with `docket`
  cwd: string;
  prompt: string;
}

export interface ChatTurn {
  over: Promise<string | null>; // what made the turn fail, null when it went through or was stopped
  stop(): void;
}

// A message of the owner to the agent (POST /api/chat/messages).
export interface NewChatMessage {
  text: string;
  view: ChatView | null; // what he has on screen, null when he keeps it to himself
  selection: string; // the text he selected on the page, empty for none
  files: ChatFile[];
}

export interface ChatFile {
  name: string;
  data: Uint8Array;
}

// The folder the session runs in. The files the owner attaches are kept there, where the agent may read them.
export function chatDir(home: string): string {
  return join(home, 'chat');
}

export function chatFilesDir(home: string): string {
  return join(chatDir(home), 'files');
}

// The session of the conversation. Null before its first message, and once the owner started over.
export function chatSession(home: string): string | null {
  const known = existsSync(sessionFile(home)) ? readFileSync(sessionFile(home), 'utf8').trim() : '';
  return SESSION_ID.test(known) ? known : null;
}

// The session a message goes to: the one of the conversation, a new one when there is none.
export function openChatSession(home: string): string {
  const known = chatSession(home);
  if (known) return known;
  const sessionId = crypto.randomUUID();
  mkdirSync(chatDir(home), { recursive: true });
  writeFileSync(sessionFile(home), `${sessionId}\n`);
  return sessionId;
}

// The running sessions the pages list. The chat's own is not one of them: its panel says when it works.
export function withoutChatSession(live: LiveMap, home: string): LiveMap {
  const sessionId = chatSession(home);
  if (sessionId) live.delete(sessionId);
  return live;
}

// Starts over: the next message opens a new session. Claude Code keeps the transcript of the one left.
export function forgetChatSession(home: string): void {
  rmSync(sessionFile(home), { force: true });
  rmSync(chatFilesDir(home), { recursive: true, force: true });
}

// The conversation so far. Null before the first turn of the session: Claude Code keeps no transcript of it yet.
export function chatHistory(sessionId: string, dir?: string): ChatEntry[] | null {
  return transcriptEntries(sessionId, dir)?.map(chatEntry) ?? null;
}

// What the agent reads for a message: the owner's words, then what Docket adds for it. The files he attached are
// kept on the way. `previous` is what he had on screen at his last message: a ticket he is still on is not printed
// again.
export function chatPrompt(store: Store, message: NewChatMessage, live: LiveMap, previous: string | null): string {
  const words = message.text.trim();
  const files = keepFiles(store.home, message.files);
  const view = describeView(store, message.view, live, previous);
  const told = [CONTEXT_INTRO, view?.text, selectionNote(message.selection), filesNote(files)].filter(Boolean);
  const shown: Shown = { about: view?.about ?? null, files: files.map((path) => basename(path)), words: words.length };
  const context = `${CONTEXT_MARK}\n${told.join('\n\n')}\n${SHOWN_MARK} ${JSON.stringify(shown)}`;
  return [words, context].filter(Boolean).join('\n\n');
}

// What the owner wrote, apart from what Docket added to it. Only the last line of the prompt is trusted to tell:
// the rest quotes tickets, which may hold anything.
export function splitPrompt(prompt: string): Pick<ChatPrompt, 'text' | 'about' | 'files'> {
  const last = prompt.slice(prompt.lastIndexOf('\n') + 1);
  const shown = last.startsWith(SHOWN_MARK) ? Shown.safeParse(parseJson(last.slice(SHOWN_MARK.length))) : null;
  if (!shown?.success) return { text: prompt, about: null, files: [] };
  const { words, ...rest } = shown.data;
  return { text: prompt.slice(0, words), ...rest };
}

// The model and effort of the chat's agent, chosen from the chat itself.
export function chatAgent(home: string): AgentLaunch {
  return readAgentSetting(home, CHAT_AGENT);
}

export function setChatAgent(home: string, agent: AgentLaunch): AgentLaunch {
  return writeAgentSetting(home, CHAT_AGENT, agent);
}

// Quick answers first: the owner waits in front of it.
const CHAT_AGENT: AgentSetting = {
  model: 'CHAT_AGENT_MODEL',
  effort: 'CHAT_AGENT_EFFORT',
  fallback: { model: 'claude-sonnet-5-5', effort: 'medium' },
};

const SESSION_ID = /^[0-9a-f-]{36}$/;
const SELECTION_MAX = 4000;

// Opens what Docket adds to a message.
const CONTEXT_MARK = '[docket-context]';
const CONTEXT_INTRO =
  'Added by Docket, not typed by the owner: where he is in the web UI as he writes. Its last line is for the UI.';
// Closes it, on the last line of the prompt: what the UI shows of the message once it is read back from the
// transcript, and how long the words of the owner are, at its start.
const SHOWN_MARK = '[docket-shown]';
const Shown = z.object({ about: z.string().nullable(), files: z.array(z.string()), words: z.number().int().min(0) });
type Shown = z.infer<typeof Shown>;

const PAGES: Record<Exclude<ChatView['page'], 'app' | 'ticket'>, { about: string; text: string }> = {
  overview: {
    about: 'Overview',
    text: 'He is on the Overview: what waits for him (questions, requests, reviews, blocked merges) and the latest activity.',
  },
  agents: { about: 'Agents', text: 'He is on the Agents page: every Claude Code session, its state and its tickets.' },
  journal: {
    about: 'Journal',
    text: 'He is on the Journal: what the server did on its own and the problems it met (docket journal).',
  },
  settings: { about: 'Settings', text: 'He is on the Settings page.' },
};

function sessionFile(home: string): string {
  return join(chatDir(home), 'session');
}

function transcriptEntries(sessionId: string, dir?: string): ConversationEntry[] | null {
  try {
    return readConversation(sessionId, dir);
  } catch (error) {
    if (error instanceof DocketError && error.kind === 'not_found') return null;
    throw error;
  }
}

function chatEntry(entry: ConversationEntry): ChatEntry {
  return entry.kind === 'prompt' ? { ...entry, ...splitPrompt(entry.text) } : entry;
}

// What the owner has on screen, in a word for the UI and in full for the agent. Null when he sent none, or
// when it is gone: a ticket deleted since, a page of an app that no longer exists.
function describeView(
  store: Store,
  view: ChatView | null,
  live: LiveMap,
  previous: string | null,
): { about: string; text: string } | null {
  if (!view) return null;
  try {
    if (view.page === 'ticket') return describeTicket(store, view.ticketId, live, previous);
    if (view.page === 'app') return describeApp(store, view.app);
    return PAGES[view.page];
  } catch (error) {
    if (error instanceof DocketError && error.kind === 'not_found') return null;
    throw error;
  }
}

// The ticket whole, as `docket show` prints it: the agent starts with all it needs to understand "this ticket".
function describeTicket(store: Store, ref: string, live: LiveMap, previous: string | null) {
  const detail = getTicketDetail(store, ref, live);
  if (previous === detail.id) {
    const text = `He is still on the ticket ${detail.id}, printed with an earlier message: docket show ${detail.id} prints it as it is now.`;
    return { about: detail.id, text };
  }
  const printed = formatTicketDetail(detail, store.home, DEFAULT_EVENTS);
  return { about: detail.id, text: `He is looking at the ticket ${detail.id}:\n\n${printed}` };
}

function describeApp(store: Store, ref: string) {
  const app = getApp(store, ref);
  const text = `He is on the page of the app ${app.name} (key ${app.key}, tickets ${app.prefix}-N): docket list ${app.key} lists its open tickets.`;
  return { about: app.name, text };
}

function selectionNote(selection: string): string {
  const text = selection.trim().slice(0, SELECTION_MAX);
  return text ? `Text he selected on the page:\n${text.replace(/^/gm, '> ')}` : '';
}

function filesNote(paths: string[]): string {
  if (!paths.length) return '';
  const list = paths.map((path) => `- ${path}`).join('\n');
  return `Files he attached to this message, read them before you answer (the Read tool shows images):\n${list}`;
}

// Writes the attached files where the agent reads them, each under a name of its own. Returns their paths.
function keepFiles(home: string, files: ChatFile[]): string[] {
  if (!files.length) return [];
  mkdirSync(chatFilesDir(home), { recursive: true });
  return files.map((file) => {
    const path = join(chatFilesDir(home), `${crypto.randomUUID().slice(0, 8)}-${safeName(file.name)}`);
    writeFileSync(path, file.data);
    return path;
  });
}

function safeName(name: string): string {
  return basename(name).replace(/[^A-Za-z0-9._-]+/g, '-') || 'file';
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
