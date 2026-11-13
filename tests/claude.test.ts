import { afterEach, describe, expect, test } from 'bun:test';
import { chmodSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeLauncher } from '../src/claude/launcher';
import type { LaunchRequest } from '../src/core/launch';
import { tempDir } from './helpers';

const SESSION = 'ab12cd34-0000-4000-8000-000000000000';
const AGENTS = [{ sessionId: 'an-interactive-session' }, { id: 'ab12cd34', sessionId: SESSION }];

const previous = { claude: process.env.DOCKET_CLAUDE, key: process.env.ANTHROPIC_API_KEY };
afterEach(() => {
  restore('DOCKET_CLAUDE', previous.claude);
  restore('ANTHROPIC_API_KEY', previous.key);
});

// A claude that logs its arguments, its working directory and its API key, answers `agents` with the
// sessions, and anything else with the given output and code.
function fakeClaude(output: string, code = 0): string {
  const dir = tempDir();
  writeFileSync(join(dir, 'agents'), JSON.stringify(AGENTS));
  writeFileSync(join(dir, 'output'), output);
  const stream = code === 0 ? '' : ' >&2';
  writeFileSync(
    join(dir, 'claude'),
    `#!/bin/sh
echo "$@" >> "${dir}/args"
pwd -P >> "${dir}/cwd"
echo "key=$ANTHROPIC_API_KEY" >> "${dir}/env"
if [ "$1" = agents ]; then cat "${dir}/agents"; exit 0; fi
cat "${dir}/output"${stream}
exit ${code}
`,
  );
  chmodSync(join(dir, 'claude'), 0o755);
  process.env.DOCKET_CLAUDE = join(dir, 'claude');
  return dir;
}

function request(): LaunchRequest {
  return { cwd: realpathSync(tempDir()), prompt: 'Work on STOIC-1', model: 'claude-sonnet-5-5', effort: 'low' };
}

describe('claude', () => {
  test('starts a background session in the folder and returns its session id', async () => {
    const dir = fakeClaude('backgrounded · ab12cd34 · stoic-1\n  claude attach ab12cd34    open in this terminal\n');
    const asked = request();
    expect(await claudeLauncher().launch(asked)).toBe(SESSION);
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe(
      '--bg --model claude-sonnet-5-5 --effort low --permission-mode auto --disallowedTools AskUserQuestion ' +
        'ScheduleWakeup Workflow ReportFindings SendFeedback PushNotification -- Work on STOIC-1\nagents --json\n',
    );
    expect(readFileSync(join(dir, 'cwd'), 'utf8').split('\n')[0]).toBe(asked.cwd);
  });

  test('removes a background session by its job id, and leaves one no longer listed', async () => {
    const dir = fakeClaude('removed ab12cd34\n');
    await claudeLauncher().remove(SESSION);
    await claudeLauncher().remove('gone-session');
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe('agents --json --all\nrm ab12cd34\nagents --json --all\n');
  });

  test('fails with why Claude Code removes no session', async () => {
    fakeClaude('Not removing ab12cd34: its worktree has unpushed commits', 1);
    expect(claudeLauncher().remove(SESSION)).rejects.toThrow('its worktree has unpushed commits');
  });

  test('keeps an API key of the server away from Claude Code', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-test';
    const dir = fakeClaude('backgrounded · ab12cd34 · stoic-1\n');
    await claudeLauncher().launch(request());
    expect(readFileSync(join(dir, 'env'), 'utf8')).toBe('key=\nkey=\n');
  });

  test('stops a background session by its job id', async () => {
    const dir = fakeClaude('stopped ab12cd34\n');
    await claudeLauncher().stop('ab12cd34');
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe('stop ab12cd34\n');
    fakeClaude("No job matching 'ab12cd34'. Run 'claude agents' to list running sessions.", 1);
    expect(claudeLauncher().stop('ab12cd34')).rejects.toThrow("No job matching 'ab12cd34'");
  });

  test('fails with what Claude Code says, or that it is missing', async () => {
    fakeClaude('Workspace not trusted. Run `claude` in /tmp/app once and accept the trust prompt, then retry.', 1);
    expect(claudeLauncher().launch(request())).rejects.toThrow('Workspace not trusted. Run `claude` in /tmp/app once');
    fakeClaude('Nothing to see here');
    expect(claudeLauncher().launch(request())).rejects.toThrow('started no background session: Nothing to see here');
    process.env.DOCKET_CLAUDE = join(tempDir(), 'missing-claude');
    expect(claudeLauncher().launch(request())).rejects.toThrow();
  });
});

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
