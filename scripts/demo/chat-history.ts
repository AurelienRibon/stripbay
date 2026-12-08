import { mkdirSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chatDir, chatPrompt } from '../../src/core/chat';
import type { Store } from '../../src/core/db';
import type { LiveMap } from '../../src/core/live';
import { transcriptsFolder } from '../../src/core/transcript-tail';
import type { ChatView } from '../../src/core/types';

// The conversations of the chat before the demo starts, for its welcome and its list: each one a transcript in the
// chat's folder, as the demo claude writes them, dated by its last message. Stripbay finds them there on its first
// look, as it found the owner's own when it began to keep an index of them.

interface DemoConversation {
  hoursAgo: number;
  messages: { text: string; view: ChatView | null; reply: string }[];
}

const HOUR = 3600_000;
const NO_LIVE: LiveMap = new Map();

const DEMO_CONVERSATIONS: DemoConversation[] = [
  {
    hoursAgo: 2,
    messages: [
      {
        text: 'Il en est où, le clignotement du graphique ?',
        view: { page: 'ticket', ticketId: 'STORM-3' },
        reply: 'STORM-3 is in review: the fix waits for your approval, its pull request is green.',
      },
    ],
  },
  {
    hoursAgo: 20,
    messages: [
      {
        text: 'What needs me right now?',
        view: { page: 'overview' },
        reply: 'Two reviews (STORM-3, BRICK-2) and one question on CRAFT-2.',
      },
      {
        text: 'And the blocked ones?',
        view: { page: 'ticket', ticketId: 'STORM-4' },
        reply: 'STORM-4 waits for your choice of PDF library.',
      },
    ],
  },
  {
    hoursAgo: 50,
    messages: [
      {
        text: 'Why do the tenants get every email twice?',
        view: { page: 'ticket', ticketId: 'BRICK-4' },
        reply: 'Two workers pick up the same job: BRICK-4 says so, and waits for a fix of the queue.',
      },
    ],
  },
  {
    hoursAgo: 80,
    messages: [
      {
        text: 'What should I look at first?',
        view: { page: 'app', app: 'brickwise' },
        reply: 'BRICK-2, in review since yesterday.',
      },
    ],
  },
  {
    hoursAgo: 120,
    messages: [
      {
        text: 'Schedule this ticket for Monday 9:00',
        view: { page: 'ticket', ticketId: 'STORM-3' },
        reply: 'Done: STORM-3 starts Monday at 9:00.',
      },
    ],
  },
];

export function seedChatHistory(store: Store, projectsDir: string): void {
  mkdirSync(chatDir(store.home), { recursive: true });
  const folder = transcriptsFolder(projectsDir, realpathSync(chatDir(store.home)));
  mkdirSync(folder, { recursive: true });
  for (const conversation of DEMO_CONVERSATIONS) writeConversation(store, folder, conversation);
}

function writeConversation(store: Store, folder: string, conversation: DemoConversation): void {
  const sessionId = crypto.randomUUID();
  const last = new Date(Date.now() - conversation.hoursAgo * HOUR);
  let previous: string | null = null;
  const lines = conversation.messages.flatMap(({ text, view, reply }) => {
    const prompt = chatPrompt(store, { sessionId, text, view, selection: '', files: [] }, NO_LIVE, previous);
    previous = view?.page === 'ticket' ? view.ticketId : null;
    const at = last.toISOString();
    return [
      record(sessionId, at, { type: 'user', message: { role: 'user', content: prompt } }),
      record(sessionId, at, {
        type: 'assistant',
        message: { role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: reply }] },
      }),
    ];
  });
  const path = join(folder, `${sessionId}.jsonl`);
  writeFileSync(path, lines.join(''));
  utimesSync(path, last, last);
}

function record(sessionId: string, timestamp: string, body: object): string {
  return `${JSON.stringify({ sessionId, timestamp, ...body })}\n`;
}
