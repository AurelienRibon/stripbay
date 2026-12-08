import { computed, ref, shallowRef } from 'vue';
import { applyChatStep } from '../../../src/core/chat-rules';
import type {
  ActivityItem,
  AgentLaunch,
  ChatConversation,
  ChatEntry,
  ChatEvent,
  ChatState,
} from '../../../src/core/types';
import {
  CHAT_STREAM,
  fetchChat,
  fetchChatConversations,
  fetchOwnerMoves,
  resumeChat,
  sendChatMessage,
  startChatOver,
  stopChat,
  updateChatAgent,
  type ChatMessage,
} from '../lib/api';
import { attempt } from './toast';

// The chat with the agent, one for the whole UI: its panel follows the owner from page to page. The server holds
// the conversation, and streams the turn the agent works on, which this page follows while it is visible. It keeps
// the conversations before, to pick one up again.

const OPEN_KEY = 'stripbay-chat-open';
const MOVES_SHOWN = 3;

const state = shallowRef<ChatState | null>(null);
const turn = shallowRef<ChatEntry[]>([]); // the turn the agent works on, as streamed
const open = ref(sessionStorage.getItem(OPEN_KEY) === '1');
const unread = ref(false); // the agent answered while the panel was closed
const conversations = shallowRef<ChatConversation[] | null>(null); // null until read
const moves = shallowRef<ActivityItem[]>([]); // what the owner last did on tickets
let stream: EventSource | null = null;
let reads = 0; // counts what makes an answer still on its way out of date

export const chat = {
  open,
  unread,
  // False until the server says it runs an agent: no button before.
  enabled: computed(() => state.value?.enabled ?? false),
  sessionId: computed(() => state.value?.sessionId ?? null),
  entries: computed(() => [...(state.value?.entries ?? []), ...turn.value]),
  busy: computed(() => state.value?.busy ?? false),
  error: computed(() => state.value?.error ?? null),
  agent: computed(() => state.value?.agent ?? null),
  conversations,
  moves,
  show,
  hide,
  send,
  stop,
  startOver,
  resume,
  setAgent,
  loadConversations,
};

// Reads the conversation, and follows the agent when it is at work. A tab left in the background follows nothing:
// the stream is one of the few connections a browser allows per host.
export function startChat(): void {
  document.addEventListener('visibilitychange', () => (document.hidden ? unfollow() : void load()));
  if (!document.hidden) void load();
}

function show(): void {
  setOpen(true);
  unread.value = false;
  void load(); // another tab may have written meanwhile
}

function hide(): void {
  setOpen(false);
}

// Resolves to whether the message left: the composer keeps it otherwise.
async function send(message: ChatMessage): Promise<boolean> {
  const sessionId = state.value?.sessionId ?? null;
  const prompt = await attempt(() => sendChatMessage(message, sessionId));
  if (!prompt || !state.value) return false;
  reads++;
  state.value = { ...state.value, busy: true, error: null };
  turn.value = [prompt];
  follow();
  return true;
}

async function stop(): Promise<void> {
  await attempt(stopChat);
}

async function startOver(): Promise<void> {
  const fresh = await attempt(startChatOver);
  if (!fresh) return;
  reads++;
  settle(fresh);
}

// Resolves to whether the conversation is the one shown now.
async function resume(sessionId: string): Promise<boolean> {
  const fresh = await attempt(() => resumeChat(sessionId));
  if (!fresh) return false;
  reads++;
  settle(fresh);
  return true;
}

// What the chat offers to go back to: the conversations, and the tickets the owner just acted on. Each keeps what
// it showed when the server does not answer.
async function loadConversations(): Promise<void> {
  const [listed, done] = await Promise.all([
    fetchChatConversations().catch(() => null),
    fetchOwnerMoves(MOVES_SHOWN).catch(() => null),
  ]);
  if (listed) conversations.value = listed;
  if (done) moves.value = done;
}

async function setAgent(agent: AgentLaunch): Promise<void> {
  const saved = await attempt(() => updateChatAgent(agent));
  if (saved && state.value) state.value = { ...state.value, agent: saved };
}

function setOpen(value: boolean): void {
  open.value = value;
  sessionStorage.setItem(OPEN_KEY, value ? '1' : '0');
}

// Resolves to whether the server answered. An answer that something newer overtook (a message sent, another
// read) is dropped: it would take the turn that just started off the screen.
async function load(): Promise<boolean> {
  const read = ++reads;
  const fresh = await fetchChat().catch(() => null);
  if (!fresh) return false;
  if (read !== reads) return true;
  if (fresh.busy) {
    state.value = fresh;
    follow();
  } else settle(fresh);
  return true;
}

// The conversation holds every turn: none is in progress anymore.
function settle(fresh: ChatState): void {
  unfollow();
  state.value = fresh;
  turn.value = [];
}

function follow(): void {
  if (stream) return;
  stream = new EventSource(CHAT_STREAM);
  stream.addEventListener('message', (event) => onEvent(JSON.parse(event.data)));
  // It reconnects by itself, and the server sends the turn whole again. After an HTTP error it closes for good.
  stream.addEventListener('error', () => {
    if (stream?.readyState === EventSource.CLOSED) unfollow();
  });
}

function unfollow(): void {
  stream?.close();
  stream = null;
}

function onEvent(event: ChatEvent): void {
  if (event.type === 'turn') turn.value = event.entries;
  else if (event.type === 'end') void onTurnEnd();
  else turn.value = applyChatStep(turn.value, event);
}

// The turn is in the conversation now: read from there, it takes the place of what was streamed. A server that
// does not answer leaves what was streamed on screen.
async function onTurnEnd(): Promise<void> {
  unfollow();
  if (!open.value) unread.value = true;
  if (!(await load()) && state.value) state.value = { ...state.value, busy: false };
}
