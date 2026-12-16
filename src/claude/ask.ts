import { homedir } from 'node:os';
import { z } from 'zod';
import { parseRecord } from '../core/conversation';
import { StripbayError } from '../core/errors';
import type { AgentEffort } from '../core/types';
import { claudeBinary, claudeEnv } from './binary';

// Stripbay's own short calls to Claude (the helpers: the ticket rewrite, the branch names, the explanations of
// refused calls, the conclusions of closed tickets) go through Claude Code, on the owner's Claude login like his agents: no API key. Each is a print session that answers
// once, in the shape of `answer`, and is not kept. It loads none of the owner's settings, CLAUDE.md, skills, hooks
// or MCP servers, and has no tool: only the system prompt given speaks to the model.
export interface ClaudeQuestion<T> {
  model: string;
  effort: AgentEffort;
  system: string;
  content: QuestionBlock[];
  answer: z.ZodType<T>;
  timeoutMs: number;
}

// What the question says: text, and images the model reads.
export type QuestionBlock =
  { type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } };

// On its own, Claude Code would have a stronger model advise the session, a second model for one short answer.
const SESSION_ENV = { CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1' };
// A print session listens to the other sessions of the machine as any other does: a message of one of them would
// be a second turn, and its answer the one returned.
const SEALED = { crossSessionInbound: 'refuse' };

// The answer, or null when the model gave none (it declined). Rejects with what Claude Code said when the call failed.
export async function askClaude<T>(question: ClaudeQuestion<T>): Promise<T | null> {
  const child = Bun.spawn([claudeBinary(), ...questionArgs(question)], {
    cwd: homedir(),
    stdin: new Blob([`${JSON.stringify(userMessage(question.content))}\n`]),
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: question.timeoutMs,
    env: { ...claudeEnv(), ...SESSION_ENV },
  });
  const [stdout, stderr] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const result = sessionResult(stdout, stderr, child, question.timeoutMs);
  return result.structured_output === undefined ? null : question.answer.parse(result.structured_output);
}

// How a print session ended, from what it printed on stream-json. Throws what Claude Code said when it failed, or
// said nothing.
export function sessionResult(stdout: string, stderr: string, child: Bun.Subprocess, timeoutMs: number): SessionResult {
  const result = stdout
    .split('\n')
    .map(resultRecord)
    .findLast((record) => record !== null);
  if (!result) throw new StripbayError('failed', failure(child, stderr, timeoutMs), stderr.trim());
  if (result.is_error) throw new StripbayError('failed', `Claude Code: ${whyFailed(result)}`);
  return result;
}

// Images only pass as content blocks of a message on stream-json, which is then the output format too. Claude Code
// validates the schema as draft-07: it refuses zod's default, draft 2020-12.
function questionArgs(question: ClaudeQuestion<unknown>): string[] {
  return [
    '-p',
    ...['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'],
    ...['--model', question.model, '--effort', question.effort],
    ...['--system-prompt', question.system],
    ...['--json-schema', JSON.stringify(z.toJSONSchema(question.answer, { target: 'draft-7' }))],
    ...['--tools', '', '--safe-mode', '--no-session-persistence'],
    ...['--settings', JSON.stringify(SEALED)],
  ];
}

function userMessage(content: QuestionBlock[]) {
  return { type: 'user', message: { role: 'user', content } };
}

// The last line of the output: how the session ended, with the answer it gave.
const Result = z.object({
  type: z.literal('result'),
  subtype: z.string(),
  is_error: z.boolean(),
  result: z.string().optional(),
  errors: z.array(z.string()).optional(),
  structured_output: z.unknown().optional(),
});

export type SessionResult = z.infer<typeof Result>;

function resultRecord(line: string): SessionResult | null {
  const parsed = Result.safeParse(parseRecord(line));
  return parsed.success ? parsed.data : null;
}

// A session that failed before its first turn (no such conversation to resume) says why in `errors` only.
function whyFailed(result: SessionResult): string {
  return result.result || result.errors?.[0] || result.subtype;
}

// Killed at the end of its time, Claude Code says nothing.
function failure(child: Bun.Subprocess, stderr: string, timeoutMs: number): string {
  if (child.signalCode) return `Claude Code gave no answer within ${timeoutMs / 1000} s`;
  const said = stderr.trim().split('\n')[0];
  return said ? `Claude Code: ${said}` : `Claude Code gave no answer (exit code ${child.exitCode})`;
}
