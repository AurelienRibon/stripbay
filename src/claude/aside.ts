import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { readAgentSetup } from '../core/agent-setup';
import { asidePrompt } from '../core/aside-prompt';
import type { AsideAnswerer, AsideBrief } from '../core/asides';
import { claudeProjectsDir } from '../core/config';
import { StripbayError } from '../core/errors';
import { sessionResult } from './ask';
import { claudeBinary, claudeEnv } from './binary';

// Answers the side questions with Claude Code: a print session that forks the conversation of the session
// (`--resume <id> --fork-session`) under an id of its own, and answers once. Nothing of it is kept
// (`--no-session-persistence`): the transcript of the session does not change, whether it runs or not. The copy has
// no tool, no MCP server and none of the owner's settings, hooks or skills: all it can do is write its answer, in
// one request to the model (ANSWER_ONLY, QUIET). It thinks with the model of the session, as its transcript names it.
// On the owner's Claude login. Without the tools of the session, the copy shares no prompt cache with it: the first
// question reads the whole conversation again, the next ones within the hour read the cache the first one left.

const EFFORT = 'medium';
// A long conversation read whole, then the answer.
const TIMEOUT_MS = 180_000;
// What Claude Code would do around the answer, on its own: have a stronger model advise the copy (a tool of the API,
// which `--tools ''` leaves in), and summarize a conversation close to its limit before answering from the summary.
const ANSWER_ONLY = { CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1', DISABLE_AUTO_COMPACT: '1' };
// A print session listens to the other sessions of the machine as any other does: a message of one of them would
// be a second turn of the copy, and its answer.
const QUIET = { crossSessionInbound: 'refuse' };

export function claudeAsides(): AsideAnswerer {
  return async (brief, copyId) => {
    const child = Bun.spawn([claudeBinary(), ...copyArgs(brief, copyId)], {
      cwd: folderOf(brief),
      stdin: new Blob([asidePrompt(brief)]),
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: TIMEOUT_MS,
      env: { ...claudeEnv(), ...ANSWER_ONLY },
    });
    const [stdout, stderr] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    const answer = sessionResult(stdout, stderr, child, TIMEOUT_MS).result?.trim();
    if (!answer) throw new StripbayError('failed', 'Claude Code ended the answer with nothing written');
    return answer;
  };
}

// The question comes on stdin: after `--tools ''`, Claude Code would read it as a tool name.
function copyArgs(brief: AsideBrief, copyId: string): string[] {
  const model = readAgentSetup(claudeProjectsDir(), brief.sessionId, brief.cwd)?.model;
  return [
    '-p',
    ...['--output-format', 'stream-json', '--verbose'],
    ...['--resume', brief.sessionId, '--fork-session', '--session-id', copyId, '--no-session-persistence'],
    ...(model ? ['--model', model] : []),
    ...['--effort', EFFORT],
    ...['--tools', '', '--safe-mode', '--strict-mcp-config'],
    ...['--settings', JSON.stringify(QUIET)],
  ];
}

// Claude Code finds a session from the folder it resumes in, and from any other once that folder is gone.
function folderOf(brief: AsideBrief): string {
  return brief.cwd && existsSync(brief.cwd) ? brief.cwd : homedir();
}
