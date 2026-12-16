import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { z } from 'zod';
import { readAgentSetup } from '../core/agent-setup';
import { asidePrompt } from '../core/aside-prompt';
import type { AsideAnswerer, AsideBrief } from '../core/asides';
import { claudeProjectsDir } from '../core/config';
import { parseRecord } from '../core/conversation';
import { StripbayError } from '../core/errors';
import { transcriptPath } from '../core/transcript-tail';
import { sessionResult } from './ask';
import { claudeBinary, claudeEnv } from './binary';

// Answers the side questions with Claude Code: a print session that forks the conversation of the session
// (`--resume <id> --fork-session`) under an id of its own, and answers once. Nothing of it is kept
// (`--no-session-persistence`): the transcript of the session does not change, whether it runs or not. It thinks
// with the model of the session, as its transcript names it, on the owner's Claude login.
//
// The copy sends the model what the session sends, its tools included: the conversation is then read from the
// prompt cache the session keeps warm (an hour after its last turn), at a tenth of its price, in a few seconds.
// Without them the request is another one, and the whole conversation is written to the cache again. Only what the
// copy adds is written (the question, and the tools the session was started without), beside what the session
// cached, which stays as it is (cacheEnv).
// So the tools are there and none runs: a hook refuses each call before it starts (SEALED), `dontAsk` refuses those
// that ask for a permission should the hook not run, and an answer that comes with a call nothing refused is not
// given (callsNotRefused). The copy loads none of the owner's settings, hooks, plugins or MCP servers, and none of
// the project's.

const EFFORT = 'medium';
// A long conversation read whole when its cache is gone, then the answer.
const TIMEOUT_MS = 180_000;
const COPY_ENV = {
  // On its own, Claude Code would have a stronger model advise the copy.
  CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1',
  // And summarize a conversation close to its limit, to answer from the summary.
  DISABLE_AUTO_COMPACT: '1',
};
// A session keeps its conversation in the cache for an hour after its last request, which its transcript dates.
// Counted short: a session taken for asleep too early only pays the long cache on the few lines of a question.
const CACHE_KEPT_MS = 55 * 60_000;
// What a refused call is told. Exit code 2 is how a hook refuses.
const NO_TOOL = 'A side question takes no tool: answer from what the conversation holds';
// A print session listens to the other sessions of the machine as any other does: a message of one of them would
// be a second turn of the copy, and its answer.
const SEALED = {
  crossSessionInbound: 'refuse',
  hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `echo '${NO_TOOL}' >&2; exit 2` }] }] },
};

export function claudeAsides(): AsideAnswerer {
  return async (brief, copyId) => {
    const child = Bun.spawn([claudeBinary(), ...copyArgs(brief, copyId)], {
      cwd: folderOf(brief),
      stdin: new Blob([asidePrompt(brief)]),
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: TIMEOUT_MS,
      env: { ...claudeEnv(), ...COPY_ENV, ...cacheEnv(brief) },
    });
    const [stdout, stderr] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    const answer = sessionResult(stdout, stderr, child, TIMEOUT_MS).result?.trim();
    const ran = callsNotRefused(stdout);
    if (ran.length) {
      throw new StripbayError(
        'failed',
        `The copy called ${ran.join(', ')} and nothing refused it: its answer is not given`,
      );
    }
    if (!answer) throw new StripbayError('failed', 'Claude Code ended the answer with nothing written');
    return answer;
  };
}

// The question comes on stdin: after `--setting-sources ''`, Claude Code would read it as a list of sources.
// No tool is taken out of the request (`--tools`, `--disallowedTools`): the session has them.
function copyArgs(brief: AsideBrief, copyId: string): string[] {
  const model = readAgentSetup(claudeProjectsDir(), brief.sessionId, brief.cwd)?.model;
  return [
    '-p',
    ...['--output-format', 'stream-json', '--verbose'],
    ...['--resume', brief.sessionId, '--fork-session', '--session-id', copyId, '--no-session-persistence'],
    ...(model ? ['--model', model] : []),
    ...['--effort', EFFORT],
    ...['--setting-sources', '', '--strict-mcp-config'],
    ...['--permission-mode', 'dontAsk', '--settings', JSON.stringify(SEALED)],
  ];
}

// How long the cache keeps what the copy writes there. While the session has the conversation in it, the copy only
// adds its question, which nobody reads again: five minutes, the cheapest. Once that cache is gone, the copy writes
// the conversation whole, for the hour of any session: the questions that follow read it, and the session itself
// when it goes on.
function cacheEnv(brief: AsideBrief): { CLAUDE_CODE_PROMPT_CACHE_TTL?: string } {
  const transcript = transcriptPath(claudeProjectsDir(), brief.sessionId, brief.cwd);
  const lastRequest = statSync(transcript, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  return Date.now() - lastRequest < CACHE_KEPT_MS ? { CLAUDE_CODE_PROMPT_CACHE_TTL: '5m' } : {};
}

// Claude Code finds a session from the folder it resumes in, and from any other once that folder is gone.
function folderOf(brief: AsideBrief): string {
  return brief.cwd && existsSync(brief.cwd) ? brief.cwd : homedir();
}

// The tools the copy called without the hook refusing them, by name, from what it printed on stream-json. None, as
// long as Claude Code runs the hook.
function callsNotRefused(stdout: string): string[] {
  const blocks = stdout.split('\n').flatMap((line) => {
    const turn = Turn.safeParse(parseRecord(line));
    return turn.success ? turn.data.message.content : [];
  });
  const names = new Map(every(Call, blocks).map((call) => [call.id, call.name]));
  return every(CallResult, blocks)
    .filter((result) => !JSON.stringify(result.content).includes(NO_TOOL))
    .map((result) => names.get(result.tool_use_id) ?? 'a tool');
}

function every<T>(shape: z.ZodType<T>, blocks: unknown[]): T[] {
  return blocks.flatMap((block) => {
    const parsed = shape.safeParse(block);
    return parsed.success ? [parsed.data] : [];
  });
}

// A turn of the copy, or what its calls were answered.
const Turn = z.object({
  type: z.enum(['assistant', 'user']),
  message: z.object({ content: z.array(z.unknown()) }),
});
const Call = z.object({ type: z.literal('tool_use'), id: z.string(), name: z.string() });
const CallResult = z.object({ type: z.literal('tool_result'), tool_use_id: z.string(), content: z.unknown() });
