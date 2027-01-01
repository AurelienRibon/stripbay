import type { BunRequest } from 'bun';
import {
  chatAgent,
  chatDir,
  chatFilesDir,
  chatHistory,
  chatPrompt,
  setChatAgent,
  splitPrompt,
  type ChatAgent,
  type ChatTurn,
  type NewChatMessage,
} from '../core/chat';
import {
  conversationFor,
  leaveConversation,
  listConversations,
  noteMessage,
  noteTurnEnd,
  resumeConversation,
  shownConversation,
} from '../core/chat-conversations';
import { applyChatStep, type ChatStep } from '../core/chat-rules';
import { nowIso, type Store } from '../core/db';
import { recordJournal } from '../core/stripbay-journal';
import { StripbayError } from '../core/errors';
import type { LiveMap } from '../core/live';
import type { ChatEntry, ChatEvent, ChatPrompt, ChatState } from '../core/types';
import { requireClaudeLogin } from './claude-login';
import { storedFile } from './files';
import { guarded, json, type ServerContext } from './http';
import { parseAgentLaunch, parseChatMessage, parseChatResume } from './input';
import { inside } from './web-ui';

const HEARTBEAT_MS = 20_000;
// Nothing the pages show changes with these requests: the agent writes with `stripbay`, which they are told of.
const QUIET = { writes: false };

// The chat of the web UI, served: the conversation, the messages of the owner, and the turn the agent works on,
// streamed step by step to the pages that follow it.
export function chatRoutes(ctx: ServerContext) {
  const desk = () => {
    if (!ctx.chat) throw new StripbayError('invalid', 'This server runs no agent to chat with');
    return ctx.chat;
  };
  return {
    '/api/chat': {
      GET: guarded(ctx, () => json(ctx.chat?.state() ?? withoutAgent(ctx.store))),
      // Starts over: the next message opens a new conversation.
      DELETE: guarded(ctx, () => json(desk().startOver()), QUIET),
    },
    '/api/chat/messages': {
      POST: guarded(
        ctx,
        async (req) => {
          const message = await parseChatMessage(req);
          await requireClaudeLogin(ctx);
          return json(desk().send(message), 201);
        },
        QUIET,
      ),
    },
    // The conversations to pick up again, latest first.
    '/api/chat/conversations': { GET: guarded(ctx, () => json(listConversations(ctx.store.home))) },
    '/api/chat/resume': {
      POST: guarded(ctx, async (req) => json(desk().resume(parseChatResume(await req.json()))), QUIET),
    },
    '/api/chat/stop': { POST: guarded(ctx, () => json(desk().stop()), QUIET) },
    '/api/chat/agent': {
      PUT: guarded(ctx, async (req) => json(setChatAgent(ctx.store.home, parseAgentLaunch(await req.json()))), QUIET),
    },
    '/api/chat/stream': {
      GET: guarded(ctx, (req, server) => {
        server.timeout(req, 0);
        return turnStream(desk(), req);
      }),
    },
    '/api/chat/files/:name': {
      GET: guarded(ctx, (req: BunRequest<'/api/chat/files/:name'>) =>
        storedFile(req, inside(chatFilesDir(ctx.store.home), req.params.name)),
      ),
    },
  };
}

// The conversation with the agent, one turn at a time.
export interface ChatDesk {
  state(): ChatState;
  // Starts a turn of the agent on the message. Returns it as the conversation shows it.
  send(message: NewChatMessage): ChatPrompt;
  // The turn the agent works on, whole, then each of its steps, then its end. Returns how to stop following.
  follow(listener: (event: ChatEvent) => void): () => void;
  // Interrupts the turn the agent works on: what it said of it stays.
  stop(): ChatState;
  startOver(): ChatState;
  // Makes the conversation current again: the next message continues it. Refused while the agent works.
  resume(sessionId: string): ChatState;
}

interface RunningTurn {
  sessionId: string;
  before: ChatEntry[]; // the conversation the turn continues
  entries: ChatEntry[]; // the prompt of the owner, then the steps of the agent
  listeners: Set<(event: ChatEvent) => void>;
  turn: ChatTurn;
}

export function openChatDesk(store: Store, agent: ChatAgent, live: () => LiveMap): ChatDesk {
  const { home } = store;
  let running: RunningTurn | null = null;
  let failure: string | null = null;

  function state(): ChatState {
    const sessionId = running?.sessionId ?? shownConversation(home, Date.now());
    const entries = running?.before ?? (sessionId ? chatHistory(sessionId) : null) ?? [];
    const error = sessionId ? failure : null;
    return { enabled: true, sessionId, entries, busy: running !== null, error, agent: chatAgent(home) };
  }

  function send(message: NewChatMessage): ChatPrompt {
    refuseWhileRunning();
    if (!message.text.trim() && !message.files.length) throw new StripbayError('invalid', 'Write a message to send');
    const sessionId = conversationFor(home, message.sessionId);
    const before = chatHistory(sessionId);
    const prompt = chatPrompt(store, message, live(), lastAbout(before ?? []));
    const entry: ChatPrompt = { kind: 'prompt', at: nowIso(), ...splitPrompt(prompt) };
    noteMessage(home, sessionId, entry);
    const started: RunningTurn = {
      sessionId,
      before: before ?? [],
      entries: [entry],
      listeners: new Set(),
      turn: NO_TURN,
    };
    const request = { ...chatAgent(home), sessionId, started: before !== null, home, cwd: chatDir(home), prompt };
    started.turn = agent.turn(request, (step) => tell(started, step));
    failure = null;
    running = started;
    started.turn.over.then(
      (failed) => end(started, failed),
      (error: unknown) => end(started, error instanceof Error ? error.message : String(error)),
    );
    return entry;
  }

  function tell(turn: RunningTurn, step: ChatStep): void {
    turn.entries = applyChatStep(turn.entries, step);
    for (const listener of turn.listeners) listener(step);
  }

  function refuseWhileRunning(): void {
    if (running)
      throw new StripbayError('conflict', 'The agent is still on your last message: wait for it, or stop it');
  }

  // The conversation is idle from the end of the turn. A turn left behind by a conversation started over has
  // nothing to say anymore.
  function end(turn: RunningTurn, failed: string | null): void {
    noteTurnEnd(home, turn.sessionId, nowIso());
    if (running !== turn) return;
    running = null;
    failure = failed;
    if (failed) recordJournal(store, { source: 'agents', kind: 'problem', title: 'Chat agent failed', detail: failed });
    release(turn);
  }

  function release(turn: RunningTurn): void {
    for (const listener of turn.listeners) listener({ type: 'end' });
    turn.listeners.clear();
  }

  return {
    state,
    send,
    follow(listener) {
      const turn = running;
      if (!turn) {
        listener({ type: 'end' });
        return () => {};
      }
      listener({ type: 'turn', entries: turn.entries });
      turn.listeners.add(listener);
      return () => turn.listeners.delete(listener);
    },
    stop() {
      running?.turn.stop();
      return state();
    },
    startOver() {
      const turn = running;
      running = null;
      failure = null;
      turn?.turn.stop();
      if (turn) release(turn);
      leaveConversation(home);
      return state();
    },
    resume(sessionId) {
      refuseWhileRunning();
      resumeConversation(home, sessionId, nowIso());
      failure = null;
      return state();
    },
  };
}

const NO_TURN: ChatTurn = { over: Promise.resolve(null), stop() {} };

// What the owner had on screen at his last message.
function lastAbout(entries: ChatEntry[]): string | null {
  const last = entries.findLast((entry) => entry.kind === 'prompt');
  return last?.kind === 'prompt' ? last.about : null;
}

function withoutAgent(store: Store): ChatState {
  return { enabled: false, sessionId: null, entries: [], busy: false, error: null, agent: chatAgent(store.home) };
}

// Server-sent events: each `data:` line is a ChatEvent. The stream closes once the turn is over.
function turnStream(desk: ChatDesk, req: Request): Response {
  const encoder = new TextEncoder();
  let close = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          close();
        }
      };
      const heartbeat = setInterval(() => send(': ping\n\n'), HEARTBEAT_MS);
      let unfollow = () => {};
      close = () => {
        unfollow();
        clearInterval(heartbeat);
      };
      req.signal.addEventListener('abort', close);
      unfollow = desk.follow((event) => {
        send(`data: ${JSON.stringify(event)}\n\n`);
        if (event.type !== 'end') return;
        close();
        controller.close();
      });
    },
    cancel: () => close(),
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  });
}
