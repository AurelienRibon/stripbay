import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claudeChat } from '../src/claude/chat';
import { sessionSettings } from '../src/claude/session-settings';
import { claudeLauncher } from '../src/claude/launcher';
import type { ChatTurnRequest } from '../src/core/chat';
import type { ChatStep } from '../src/core/chat-rules';
import { isAlive } from '../src/core/live';
import type { LaunchRequest } from '../src/core/launch';
import { linkScript, tempDir, until } from './helpers';

const SESSION = 'ab12cd34-0000-4000-8000-000000000000';
const SERVER = 'http://127.0.0.1:7878';
const CHAT_PORT = 7879; // the server the chat runs under: its `stripbay launch` reaches that one
const AGENTS = [
  { sessionId: 'an-interactive-session', cwd: tmpdir() },
  { id: 'ab12cd34', sessionId: SESSION, cwd: tmpdir() },
];

const previous = { claude: process.env.STRIPBAY_CLAUDE, key: process.env.ANTHROPIC_API_KEY };
afterEach(() => {
  restore('STRIPBAY_CLAUDE', previous.claude);
  restore('ANTHROPIC_API_KEY', previous.key);
});

// A claude that logs its arguments, its working directory and its API key, answers `agents` with the
// sessions, and anything else with the given output and code.
function fakeClaude(output: string, code = 0, agents = AGENTS): string {
  const dir = tempDir();
  writeFileSync(join(dir, 'agents'), JSON.stringify(agents));
  writeFileSync(join(dir, 'output'), output);
  writeFileSync(join(dir, 'code'), `${code}\n`);
  linkScript(join(dir, 'claude'), CLAUDE);
  process.env.STRIPBAY_CLAUDE = join(dir, 'claude');
  return dir;
}

const CLAUDE = `#!/bin/sh
dir="\${0%/*}"
printf '%s\n' "$*" >> "$dir/args"
pwd -P >> "$dir/cwd"
echo "key=$ANTHROPIC_API_KEY" >> "$dir/env"
if [ "$1" = agents ]; then cat "$dir/agents"; exit 0; fi
read -r code < "$dir/code"
if [ "$code" = 0 ]; then cat "$dir/output"; else cat "$dir/output" >&2; fi
exit "$code"
`;

function request(instructions = ''): LaunchRequest {
  const cwd = realpathSync(tempDir());
  return { cwd, prompt: 'Work on STORM-1', model: 'claude-sonnet-5-5', effort: 'low', instructions };
}

describe('claude', () => {
  test('starts a background session in the folder and returns its session id', async () => {
    const dir = fakeClaude('backgrounded · ab12cd34 · storm-1\n  claude attach ab12cd34    open in this terminal\n');
    const asked = request();
    expect(await claudeLauncher(SERVER).launch(asked)).toBe(SESSION);
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe(
      `--bg --model claude-sonnet-5-5 --effort low --permission-mode auto --settings ${sessionSettings(SERVER, '')} ` +
        '--disallowedTools AskUserQuestion ScheduleWakeup Workflow ReportFindings SendFeedback PushNotification ' +
        '-- Work on STORM-1\nagents --json\n',
    );
    expect(readFileSync(join(dir, 'cwd'), 'utf8').split('\n')[0]).toBe(asked.cwd);
  });

  test('gives auto mode the instructions of the app as a rule of its own, after its default ones', async () => {
    const dir = fakeClaude('backgrounded · ab12cd34 · storm-1\n');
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
    const dir = fakeClaude('backgrounded · ab12cd34 · storm-1\n');
    await claudeLauncher(SERVER).launch(request());
    expect(readFileSync(join(dir, 'env'), 'utf8')).toBe('key=\nkey=\n');
  });

  test('stops a background session by its job id, once its process has exited', async () => {
    const dir = fakeClaude('stopped ab12cd34\n');
    // Claude Code answers before the process of the session exits.
    const session = Bun.spawn(['sleep', '30']);
    const stopping = claudeLauncher(SERVER).stop('ab12cd34', session.pid);
    await until(() => existsSync(join(dir, 'args')));
    session.kill();
    await stopping;
    expect(isAlive(session.pid)).toBe(false);
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe('stop ab12cd34\n');
    fakeClaude("No job matching 'ab12cd34'. Run 'claude agents' to list running sessions.", 1);
    expect(claudeLauncher(SERVER).stop('ab12cd34', session.pid)).rejects.toThrow("No job matching 'ab12cd34'");
  });

  test('wakes a background session up without any option, under the id it has', async () => {
    const dir = fakeClaude('note: woke session ab12cd34 with its saved options\nbackgrounded · ab12cd34 · storm-1\n');
    const cwd = realpathSync(tempDir());
    await claudeLauncher(SERVER).resume({ sessionId: SESSION, cwd, prompt: 'Listen again', instructions: 'Deploy' });
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe(
      `agents --json --all\n--bg --resume ${SESSION} -- Listen again\nagents --json\n`,
    );
    expect(readFileSync(join(dir, 'cwd'), 'utf8').split('\n')[1]).toBe(cwd);
  });

  test('takes a background session whose folder is gone out of the list, and resumes it in the folder given', async () => {
    const gone = { id: 'ab12cd34', sessionId: SESSION, cwd: join(tempDir(), 'merged-worktree') };
    const dir = fakeClaude('backgrounded · ab12cd34\n', 0, [gone]);
    const cwd = realpathSync(tempDir());
    await claudeLauncher(SERVER).resume({ sessionId: SESSION, cwd, prompt: 'Listen again', instructions: 'Deploy' });
    expect(readFileSync(join(dir, 'args'), 'utf8')).toBe(
      `agents --json --all\nrm ab12cd34\n--bg --resume ${SESSION} --permission-mode auto ` +
        `--settings ${sessionSettings(SERVER, 'Deploy')} -- Listen again\nagents --json\n`,
    );
    expect(readFileSync(join(dir, 'cwd'), 'utf8').split('\n')[2]).toBe(cwd);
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
    process.env.STRIPBAY_CLAUDE = join(tempDir(), 'missing-claude');
    expect(claudeLauncher(SERVER).launch(request())).rejects.toThrow();
  });
});

// A claude that logs its arguments, its folder, what it is given of the environment and its stdin, then prints
// the given output. `then`: what it does next, to exit as asked or to stay there.
function chatClaude(output: string, then = 'exit 0'): string {
  const dir = tempDir();
  writeFileSync(join(dir, 'output'), output);
  linkScript(join(dir, 'claude'), CHAT_CLAUDE.replace('THEN', then));
  process.env.STRIPBAY_CLAUDE = join(dir, 'claude');
  return dir;
}

const CHAT_CLAUDE = `#!/bin/sh
dir="\${0%/*}"
printf '%s\n' "$*" > "$dir/args"
pwd -P > "$dir/cwd"
echo "home=$STRIPBAY_HOME port=$STRIPBAY_PORT owner=$STRIPBAY_FOR_OWNER key=$ANTHROPIC_API_KEY" > "$dir/env"
cat > "$dir/stdin"
cat "$dir/output"
THEN
`;

function turnRequest(started: boolean): ChatTurnRequest {
  const home = realpathSync(tempDir());
  const setup = { model: 'claude-sonnet-5-5', effort: 'medium' } as const;
  return { ...setup, sessionId: SESSION, started, home, cwd: join(home, 'chat'), prompt: 'schedule this ticket' };
}

function record(value: object): string {
  return `${JSON.stringify(value)}\n`;
}

describe('claude chat', () => {
  test('runs a turn as a print session on the data of this server, in the name of the owner', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-not-for-claude-code';
    const reply = { type: 'content_block_start', content_block: { type: 'text', text: 'Done' } };
    const dir = chatClaude(
      record({ type: 'system', subtype: 'init' }) +
        record({ type: 'stream_event', parent_tool_use_id: null, event: reply }) +
        '{"type":"stream_ev', // cut short: skipped
    );
    const asked = turnRequest(false);
    const steps: ChatStep[] = [];
    const turn = claudeChat(CHAT_PORT).turn(asked, (step) => steps.push(step));
    expect(await turn.over).toBeNull();
    expect(steps).toMatchObject([{ type: 'entry', entry: { kind: 'reply', text: 'Done' } }]);

    const args = readFileSync(join(dir, 'args'), 'utf8');
    expect(args).toStartWith(
      '-p --output-format stream-json --verbose --include-partial-messages --model claude-sonnet-5-5 ' +
        '--effort medium --permission-mode auto --permission-prompts none --append-system-prompt You are the assistant',
    );
    expect(args).toContain('Launch an agent on a ticket now: `stripbay launch <id>`');
    expect(args).toEndWith(
      `--name Stripbay chat --session-id ${SESSION} --disallowedTools AskUserQuestion ScheduleWakeup Workflow ` +
        'ReportFindings SendFeedback PushNotification\n',
    );
    expect(readFileSync(join(dir, 'stdin'), 'utf8')).toBe('schedule this ticket');
    expect(readFileSync(join(dir, 'cwd'), 'utf8').trim()).toBe(asked.cwd);
    expect(readFileSync(join(dir, 'env'), 'utf8').trim()).toBe(`home=${asked.home} port=${CHAT_PORT} owner=1 key=`);
  });

  test('continues the session once it had a turn', async () => {
    const dir = chatClaude('');
    await claudeChat(CHAT_PORT).turn(turnRequest(true), () => {}).over;
    expect(readFileSync(join(dir, 'args'), 'utf8')).toContain(`--resume ${SESSION} --disallowedTools`);
  });

  test('tells what made the turn fail, and nothing of a turn the owner stopped', async () => {
    chatClaude(record({ type: 'result', subtype: 'success', is_error: true, result: 'API Error: 529 Overloaded' }));
    expect(await claudeChat(CHAT_PORT).turn(turnRequest(true), () => {}).over).toBe('API Error: 529 Overloaded');

    chatClaude('', 'echo "No conversation found with session ID" >&2; exit 1');
    expect(await claudeChat(CHAT_PORT).turn(turnRequest(true), () => {}).over).toBe(
      'No conversation found with session ID',
    );

    const steps: ChatStep[] = [];
    chatClaude(
      record({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text' } } }),
      'exec sleep 30',
    );
    const turn = claudeChat(CHAT_PORT).turn(turnRequest(true), (step) => steps.push(step));
    await until(() => steps.length === 1);
    turn.stop();
    expect(await turn.over).toBeNull();
  });
});

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
