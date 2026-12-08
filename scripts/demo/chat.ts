import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { splitPrompt } from '../../src/core/chat';
import { transcriptPath } from '../../src/core/transcript-tail';

// A turn of the chat's agent, played by the demo claude. It prints what `claude -p --output-format stream-json`
// prints (a tool, then a reply written word by word) and keeps the turn in the transcript of the session, so
// the conversation reads back. It does nothing of what it is asked: it tells what a real agent would have been
// given. Interrupted (SIGINT), it stops there and says so in the transcript, as Claude Code does.

type JsonRecord = Record<string, unknown>;

const WORD_MS = 28;
const TOOL_MS = 700;
const TICKET_ID = /^[A-Z][A-Z0-9]*-\d+$/;

export async function playChatTurn(projectsDir: string, sessionId: string, cwd: string, prompt: string): Promise<void> {
  const path = transcriptPath(projectsDir, sessionId, cwd);
  mkdirSync(dirname(path), { recursive: true });
  const keep = (record: JsonRecord) =>
    appendFileSync(path, `${JSON.stringify({ sessionId, cwd, timestamp: new Date().toISOString(), ...record })}\n`);
  const print = (record: JsonRecord) => console.log(JSON.stringify({ session_id: sessionId, ...record }));
  let interrupted = false;
  process.on('SIGINT', () => (interrupted = true));

  const asked = splitPrompt(prompt);
  keep(said('user', prompt));
  print({ type: 'system', subtype: 'init' });
  if (asked.about && TICKET_ID.test(asked.about)) {
    const call = {
      type: 'tool_use',
      id: `toolu_${Date.now().toString(36)}`,
      name: 'Bash',
      input: reading(asked.about),
    };
    const result = { type: 'tool_result', tool_use_id: call.id, content: `# ${asked.about} (demo: not read)` };
    for (const record of [said('assistant', [call]), said('user', [result])]) {
      print(record);
      keep(record);
      await Bun.sleep(TOOL_MS);
    }
  }
  const written = await write(answer(asked), print, () => interrupted);
  const reply = said('assistant', [{ type: 'text', text: written }]);
  print(reply);
  keep(reply);
  if (interrupted) keep(said('user', [{ type: 'text', text: '[Request interrupted by user]' }]));
  print(
    interrupted
      ? { type: 'result', subtype: 'error_during_execution', is_error: true, result: null }
      : { type: 'result', subtype: 'success', is_error: false, result: written },
  );
}

// The reply as the API streams it, a word at a time. Returns what was written when it was interrupted.
async function write(text: string, print: (record: JsonRecord) => void, interrupted: () => boolean): Promise<string> {
  const event = (body: JsonRecord) => print({ type: 'stream_event', parent_tool_use_id: null, event: body });
  event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  let written = '';
  for (const word of text.split(/(?<=\s)/)) {
    if (interrupted()) break;
    event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: word } });
    written += word;
    await Bun.sleep(WORD_MS);
  }
  return written;
}

function answer(asked: ReturnType<typeof splitPrompt>): string {
  const seen = asked.about
    ? `what you have on screen (**${asked.about}** here)`
    : 'your message, without the page you are on';
  const files = asked.files.length ? ` and the ${asked.files.length === 1 ? 'file' : 'files'} you attached` : '';
  const wrote = asked.text ? `\n\nYou wrote: "${asked.text}"` : '';
  return (
    `This is the demo: no real agent runs here, and nothing was changed.\n\n` +
    `A real one reads ${seen}${files}, then works Stripbay for you with its CLI: ` +
    `schedule a ticket, add or sort a few, launch an agent.${wrote}`
  );
}

function reading(ticketId: string): JsonRecord {
  return { command: `stripbay show ${ticketId}`, description: `Read ${ticketId}` };
}

function said(role: 'user' | 'assistant', content: string | JsonRecord[]): JsonRecord {
  return { type: role, parent_tool_use_id: null, message: { role, content } };
}
