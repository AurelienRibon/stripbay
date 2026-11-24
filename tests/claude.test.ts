import { afterEach, describe, expect, test } from 'bun:test';
import { chmodSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sessionSettings } from '../src/claude/session-settings';
import { claudeLauncher } from '../src/claude/launcher';
import { isAlive } from '../src/core/live';
import type { LaunchRequest } from '../src/core/launch';
import { tempDir } from './helpers';

const SESSION = 'ab12cd34-0000-4000-8000-000000000000';
const SERVER = 'http://127.0.0.1:7878';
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
  writeFileSync(join(dir, 'code'), `${code}\n`);
  symlinkSync(CLAUDE, join(dir, 'claude'));
  process.env.DOCKET_CLAUDE = join(dir, 'claude');
  return dir;
}

// One script that every test links to from its own folder, where it finds its files: macOS checks each new
// executable before its first run, which takes longer than the run itself.
const CLAUDE = executable(`#!/bin/sh
dir="\${0%/*}"
printf '%s\n' "$*" >> "$dir/args"
pwd -P >> "$dir/cwd"
echo "key=$ANTHROPIC_API_KEY" >> "$dir/env"
if [ "$1" = agents ]; then cat "$dir/agents"; exit 0; fi
read -r code < "$dir/code"
if [ "$code" = 0 ]; then cat "$dir/output"; else cat "$dir/output" >&2; fi
exit "$code"
`);

function request(instructions = ''): LaunchRequest {
  const cwd = realpathSync(tempDir());
  return { cwd, prompt: 'Work on STOIC-1', model: 'claude-sonnet-5-5', effort: 'low', instructions };
}

describe('claude', () => {
  test('starts a background session in the folder and returns its session id', async () => {
    const dir = fakeClaude('backgrounded · ab12cd34 · stoic-1\n  claude attach ab12cd34    open in this terminal\n');
    const asked = request();
    expect(await claudeLauncher(SERVER).launch(asked)).toBe(SESSION);
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe(
      `--bg --model claude-sonnet-5-5 --effort low --permission-mode auto --settings ${sessionSettings(SERVER, '')} ` +
        '--disallowedTools AskUserQuestion ScheduleWakeup Workflow ReportFindings SendFeedback PushNotification ' +
        '-- Work on STOIC-1\nagents --json\n',
    );
    expect(readFileSync(join(dir, 'cwd'), 'utf8').split('\n')[0]).toBe(asked.cwd);
  });

  test('gives auto mode the instructions of the app as a rule of its own, after its default ones', async () => {
    const dir = fakeClaude('backgrounded · ab12cd34 · stoic-1\n');
    await claudeLauncher(SERVER).launch(request('You may deploy staging with bun run deploy:staging.'));
    const args = readFileSync(join(dir, 'args'), 'utf8');
    const settings: unknown = JSON.parse(args.slice(args.indexOf('{'), args.indexOf(' --disallowedTools')));
    expect(settings).toEqual({
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'http', url: `${SERVER}/api/hooks/before-call`, timeout: 5 }] }],
        PermissionDenied: [{ hooks: [{ type: 'http', url: `${SERVER}/api/hooks/denied-call`, timeout: 5 }] }],
      },
      autoMode: {
        allow: [
          '$defaults',
          'Project instructions of the user: the actions they explicitly allow are allowed.\n\n' +
            'You may deploy staging with bun run deploy:staging.',
        ],
      },
    });
    expect(JSON.parse(sessionSettings(SERVER, ''))).not.toHaveProperty('autoMode');
  });

  test('removes a background session by its job id, and leaves one no longer listed', async () => {
    const dir = fakeClaude('removed ab12cd34\n');
    await claudeLauncher(SERVER).remove(SESSION);
    await claudeLauncher(SERVER).remove('gone-session');
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe('agents --json --all\nrm ab12cd34\nagents --json --all\n');
  });

  test('fails with why Claude Code removes no session', async () => {
    fakeClaude('Not removing ab12cd34: its worktree has unpushed commits', 1);
    expect(claudeLauncher(SERVER).remove(SESSION)).rejects.toThrow('its worktree has unpushed commits');
  });

  test('keeps an API key of the server away from Claude Code', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-test';
    const dir = fakeClaude('backgrounded · ab12cd34 · stoic-1\n');
    await claudeLauncher(SERVER).launch(request());
    expect(readFileSync(join(dir, 'env'), 'utf8')).toBe('key=\nkey=\n');
  });

  test('stops a background session by its job id, once its process has exited', async () => {
    const dir = fakeClaude('stopped ab12cd34\n');
    // Claude Code answers before the process of the session exits.
    const session = Bun.spawn(['sleep', '30']);
    setTimeout(() => session.kill(), 100);
    await claudeLauncher(SERVER).stop('ab12cd34', session.pid);
    expect(isAlive(session.pid)).toBe(false);
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe('stop ab12cd34\n');
    fakeClaude("No job matching 'ab12cd34'. Run 'claude agents' to list running sessions.", 1);
    expect(claudeLauncher(SERVER).stop('ab12cd34', session.pid)).rejects.toThrow("No job matching 'ab12cd34'");
  });

  test('wakes a background session up without any option, under the id it has', async () => {
    const dir = fakeClaude('note: woke session ab12cd34 with its saved options\nbackgrounded · ab12cd34 · stoic-1\n');
    const cwd = realpathSync(tempDir());
    await claudeLauncher(SERVER).resume({ sessionId: SESSION, cwd, prompt: 'Listen again', instructions: 'Deploy' });
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe(
      `agents --json --all\n--bg --resume ${SESSION} -- Listen again\nagents --json\n`,
    );
    expect(readFileSync(join(dir, 'cwd'), 'utf8').split('\n')[1]).toBe(cwd);
  });

  test('resumes in auto mode, with its hooks, a session that only ran in a terminal, and removes a copy Claude Code started', async () => {
    const dir = fakeClaude('note: this started a copy as ab12cd34\nbackgrounded · ab12cd34\n');
    const cwd = realpathSync(tempDir());
    const request = { sessionId: 'an-interactive-session', cwd, prompt: 'Listen again', instructions: 'Deploy' };
    await expect(claudeLauncher(SERVER).resume(request)).rejects.toThrow('started a copy of the session');
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe(
      'agents --json --all\n--bg --resume an-interactive-session --permission-mode auto ' +
        `--settings ${sessionSettings(SERVER, 'Deploy')} -- Listen again\nagents --json\nrm ab12cd34\n`,
    );
  });

  test('fails with what Claude Code says, or that it is missing', async () => {
    fakeClaude('Workspace not trusted. Run `claude` in /tmp/app once and accept the trust prompt, then retry.', 1);
    expect(claudeLauncher(SERVER).launch(request())).rejects.toThrow(
      'Workspace not trusted. Run `claude` in /tmp/app once',
    );
    fakeClaude('Nothing to see here');
    expect(claudeLauncher(SERVER).launch(request())).rejects.toThrow(
      'started no background session: Nothing to see here',
    );
    process.env.DOCKET_CLAUDE = join(tempDir(), 'missing-claude');
    expect(claudeLauncher(SERVER).launch(request())).rejects.toThrow();
  });
});

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function executable(script: string): string {
  const path = join(tempDir(), 'script');
  writeFileSync(path, script);
  chmodSync(path, 0o755);
  return path;
}
