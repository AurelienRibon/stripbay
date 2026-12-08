import { mkdirSync } from 'node:fs';
import type { ChatAgent, ChatTurnRequest } from '../core/chat';
import { chatBrief } from '../core/chat-brief';
import type { ChatStep } from '../core/chat-rules';
import { FOR_OWNER } from '../core/context';
import { parseRecord } from '../core/conversation';
import { claudeBinary, claudeEnv } from './binary';
import { turnReader } from './chat-stream';

// Runs the chat's agent with Claude Code: each turn is a print session (`claude -p`) that continues the same
// conversation and streams what the agent does. Like the agents of the tickets it runs on the owner's Claude
// login, in auto mode, with his settings and skills. Unlike them it ends with its turn, and acts for the owner:
// its `stripbay` writes on the data of this server, in his name.

// Tools of no use in a panel of the web UI, as for the agents Stripbay launches (launcher.ts).
const UNUSED_TOOLS = [
  'AskUserQuestion',
  'ScheduleWakeup',
  'Workflow',
  'ReportFindings',
  'SendFeedback',
  'PushNotification',
];
const SESSION_NAME = 'Stripbay chat';

// `serverUrl`: where the agent reaches the HTTP API of this server.
export function claudeChat(serverUrl: string): ChatAgent {
  return {
    turn(request, tell) {
      mkdirSync(request.cwd, { recursive: true });
      const child = Bun.spawn([claudeBinary(), ...turnArgs(request, serverUrl)], {
        cwd: request.cwd,
        stdin: new Blob([request.prompt]),
        stdout: 'pipe',
        stderr: 'pipe',
        env: { ...claudeEnv(), STRIPBAY_HOME: request.home, [FOR_OWNER]: '1' },
      });
      let stopped = false;
      return {
        over: followTurn(child, request.cwd, tell).then((failure) => (stopped ? null : failure)),
        // As Ctrl+C in a terminal: Claude Code ends the turn and keeps what was said of it.
        stop() {
          stopped = true;
          child.kill('SIGINT');
        },
      };
    },
  };
}

// Nobody answers a permission prompt there: auto mode judges each action, and what it would ask is refused.
function turnArgs(request: ChatTurnRequest, serverUrl: string): string[] {
  const session = request.started ? ['--resume', request.sessionId] : ['--session-id', request.sessionId];
  return [
    '-p',
    ...['--output-format', 'stream-json', '--verbose', '--include-partial-messages'],
    ...['--model', request.model, '--effort', request.effort],
    ...['--permission-mode', 'auto', '--permission-prompts', 'none'],
    ...['--append-system-prompt', chatBrief(serverUrl)],
    ...['--name', SESSION_NAME],
    ...session,
    ...['--disallowedTools', ...UNUSED_TOOLS],
  ];
}

type TurnProcess = Bun.Subprocess<Blob, 'pipe', 'pipe'>;

// Tells the steps as Claude Code prints them. Resolves, once it has exited, to what made the turn fail.
async function followTurn(child: TurnProcess, cwd: string, tell: (step: ChatStep) => void): Promise<string | null> {
  const reader = turnReader(cwd);
  const readSteps = eachLine(child.stdout, (line) => {
    const record = parseRecord(line);
    if (record) reader.read(record).forEach(tell);
  });
  const [stderr, code] = await Promise.all([new Response(child.stderr).text(), child.exited, readSteps]);
  if (reader.failure()) return reader.failure();
  return code === 0 ? null : stderr.trim().split('\n')[0] || `Claude Code exited with code ${code}`;
}

async function eachLine(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void): Promise<void> {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of stream) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    lines.forEach(onLine);
  }
  if (rest) onLine(rest);
}
