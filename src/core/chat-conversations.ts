import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { chatDir, splitPrompt } from './chat';
import { claudeProjectsDir } from './config';
import { conversationAt } from './conversation';
import { StripbayError } from './errors';
import type { LiveMap } from './live';
import { transcriptsFolder } from './transcript-tail';
import type { ChatConversation, ChatPrompt } from './types';

// The conversations of the chat, kept so the owner finds them again and picks one up. Claude Code keeps their
// transcripts, Stripbay an index of them (<home>/chat/conversations.json: how each began, when it was last active)
// and which one is current (<home>/chat/session): the next message continues it. One left idle for half an hour
// is parked: the chat shows it no more, and the next message opens a new one. Claude Code deletes transcripts
// after a while (cleanupPeriodDays, 30 days by default): a conversation without one is listed no more.

export const PARKED_AFTER_MS = 30 * 60_000;
const WORDS_KEPT = 200;

// The conversations, latest activity first. The chat's folder of transcripts is read once, to leave out those
// Claude Code deleted.
export function listConversations(home: string): ChatConversation[] {
  const kept = keptTranscripts(home);
  const current = chatSession(home);
  return readIndex(home)
    .filter((conversation) => conversation.sessionId === current || kept.has(conversation.sessionId))
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

// The current conversation, unless it is parked: the one the chat shows. Null when there is none.
export function shownConversation(home: string, now: number): string | null {
  const current = chatSession(home);
  const conversation = readIndex(home).find((known) => known.sessionId === current);
  return conversation && now - Date.parse(conversation.lastAt) < PARKED_AFTER_MS ? conversation.sessionId : null;
}

// The session a message goes to: the conversation the owner continues, which must be one of the chat's, else a
// new one.
export function conversationFor(home: string, sessionId: string | null): string {
  if (sessionId === null) return crypto.randomUUID();
  if (!readIndex(home).some((known) => known.sessionId === sessionId)) {
    throw new StripbayError('not_found', `The chat has no conversation ${sessionId}`);
  }
  return sessionId;
}

// A message of the owner: its conversation is current, and active as he sends it. The first one tells how it
// began, and the index forgets the conversations whose transcript is gone.
export function noteMessage(home: string, sessionId: string, prompt: ChatPrompt): void {
  const index = readIndex(home);
  const known = index.find((conversation) => conversation.sessionId === sessionId);
  const kept = known ? index : withTranscripts(index, keptTranscripts(home));
  const noted = known
    ? { ...known, pages: withPage(known.pages, prompt.about), lastAt: prompt.at }
    : firstMessage(sessionId, prompt);
  writeIndex(home, [noted, ...kept.filter((conversation) => conversation.sessionId !== sessionId)]);
  setCurrent(home, sessionId);
}

// The agent ended a turn of the conversation: it is idle from then.
export function noteTurnEnd(home: string, sessionId: string, at: string): void {
  writeIndex(home, touched(readIndex(home), sessionId, at));
}

// The owner picks a conversation up again: it is current, as if just active, and the next message continues it.
export function resumeConversation(home: string, sessionId: string, at: string): void {
  writeIndex(home, touched(readIndex(home), conversationFor(home, sessionId), at));
  setCurrent(home, sessionId);
}

// Starts over: the next message opens a new conversation. The one left stays listed, its files with it.
export function leaveConversation(home: string): void {
  rmSync(sessionFile(home), { force: true });
}

// The current conversation, parked or not. Null before the first message, and once the owner started over.
export function chatSession(home: string): string | null {
  const known = existsSync(sessionFile(home)) ? readFileSync(sessionFile(home), 'utf8').trim() : '';
  return SESSION_ID.test(known) ? known : null;
}

// The running sessions the pages list. The chat's own is not one of them: its panel says when it works.
export function withoutChatSession(live: LiveMap, home: string): LiveMap {
  const sessionId = chatSession(home);
  if (sessionId) live.delete(sessionId);
  return live;
}

// Where Claude Code keeps the transcripts of the chat. It names the folder after the real path the session runs
// in: /tmp is /private/tmp on macOS.
export function chatTranscriptsDir(home: string): string {
  const dir = chatDir(home);
  return transcriptsFolder(claudeProjectsDir(), existsSync(dir) ? realpathSync(dir) : dir);
}

const SESSION_ID = /^[0-9a-f-]{36}$/;
const IndexEntry = z.object({
  sessionId: z.string(),
  text: z.string(),
  about: z.string().nullable(),
  pages: z.array(z.string()),
  lastAt: z.string(),
});
const Index = z.array(IndexEntry);

function sessionFile(home: string): string {
  return join(chatDir(home), 'session');
}

function indexFile(home: string): string {
  return join(chatDir(home), 'conversations.json');
}

function setCurrent(home: string, sessionId: string): void {
  writeFileSync(sessionFile(home), `${sessionId}\n`);
}

// An index left unreadable lists nothing: the chat goes on, and the next message writes it again.
function readIndex(home: string): ChatConversation[] {
  if (!existsSync(indexFile(home))) return existsSync(chatDir(home)) ? importIndex(home) : [];
  const parsed = Index.safeParse(parseJson(readFileSync(indexFile(home), 'utf8')));
  return parsed.success ? parsed.data : [];
}

// Written whole then moved in place: a reader never sees half of it.
function writeIndex(home: string, index: ChatConversation[]): ChatConversation[] {
  mkdirSync(chatDir(home), { recursive: true });
  const partial = `${indexFile(home)}.partial`;
  writeFileSync(partial, `${JSON.stringify(index, null, 2)}\n`);
  renameSync(partial, indexFile(home));
  return index;
}

// The conversations held before Stripbay kept an index: each transcript in the chat's folder is one.
function importIndex(home: string): ChatConversation[] {
  const folder = chatTranscriptsDir(home);
  const index = [...keptTranscripts(home)].flatMap((sessionId) =>
    importedConversation(sessionId, join(folder, `${sessionId}.jsonl`)),
  );
  return writeIndex(home, index);
}

function importedConversation(sessionId: string, path: string): ChatConversation[] {
  const prompts = conversationAt(path).flatMap((entry) => (entry.kind === 'prompt' ? [splitPrompt(entry.text)] : []));
  const [first] = prompts;
  if (!first) return [];
  const pages = prompts.reduce<string[]>((seen, prompt) => withPage(seen, prompt.about), []);
  const lastAt = statSync(path).mtime.toISOString();
  return [{ sessionId, text: first.text.slice(0, WORDS_KEPT), about: first.about, pages, lastAt }];
}

function firstMessage(sessionId: string, prompt: ChatPrompt): ChatConversation {
  const pages = withPage([], prompt.about);
  return { sessionId, text: prompt.text.slice(0, WORDS_KEPT), about: prompt.about, pages, lastAt: prompt.at };
}

function withPage(pages: string[], about: string | null): string[] {
  return about === null || pages.includes(about) ? pages : [...pages, about];
}

function touched(index: ChatConversation[], sessionId: string, at: string): ChatConversation[] {
  return index.map((conversation) =>
    conversation.sessionId === sessionId ? { ...conversation, lastAt: at } : conversation,
  );
}

function withTranscripts(index: ChatConversation[], kept: Set<string>): ChatConversation[] {
  return index.filter((conversation) => kept.has(conversation.sessionId));
}

// The sessions whose transcript Claude Code keeps in the chat's folder.
function keptTranscripts(home: string): Set<string> {
  try {
    const names = readdirSync(chatTranscriptsDir(home));
    return new Set(names.filter((name) => name.endsWith('.jsonl')).map((name) => name.slice(0, -'.jsonl'.length)));
  } catch {
    return new Set();
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
