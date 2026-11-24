import { afterEach, describe, expect, test } from 'bun:test';
import { chmodSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeUsageReader } from '../src/claude/usage';
import { listJournal } from '../src/core/docket-journal';
import type { ClaudeUsage, JournalPage } from '../src/core/types';
import type { ChangeHub } from '../src/server/changes';
import { startServer } from '../src/server/main';
import { usageState, watchUsage } from '../src/server/usage';
import { tempDir, testStore, until } from './helpers';

const RESET = '2026-11-19T12:00:00.198516+00:00';
const USAGE: ClaudeUsage = {
  plan: 'max',
  windows: [
    { name: 'Week', usedPercent: 65, startsAt: '2026-11-12T12:00:00.000Z', resetsAt: '2026-11-19T12:00:00.000Z' },
  ],
};

const previous = { claude: process.env.DOCKET_CLAUDE, key: process.env.ANTHROPIC_API_KEY };
afterEach(() => {
  restore('DOCKET_CLAUDE', previous.claude);
  restore('ANTHROPIC_API_KEY', previous.key);
});

describe('reading the Claude usage', () => {
  test('asks Claude Code for its usage on stream-json, without a turn of the model or the API key', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-test';
    const dir = fakeClaude(answer({ subscription_type: 'max', rate_limits: { seven_day: window(65) } }));
    await claudeUsageReader()();
    const args = readFileSync(join(dir, 'args'), 'utf8');
    expect(args).toStartWith('-p --input-format stream-json --output-format stream-json');
    expect(JSON.parse(readFileSync(join(dir, 'stdin'), 'utf8'))).toMatchObject({
      type: 'control_request',
      request: { subtype: 'get_usage', skip_behaviors: true },
    });
    expect(readFileSync(join(dir, 'env'), 'utf8')).toBe('key=\n');
  });

  test('gives the limits of the plan: the 5-hour window, the week, then the models with a limit of their own', async () => {
    const limits = {
      five_hour: { utilization: 12, resets_at: '2026-11-16T18:00:00Z' },
      seven_day: window(65),
      model_scoped: [
        { display_name: 'Fable', ...window(40) },
        { display_name: 'Unused', utilization: null, resets_at: null },
      ],
    };
    fakeClaude(`{"type":"system"}\n${answer({ subscription_type: 'max', rate_limits: limits })}`);
    expect(await claudeUsageReader()()).toEqual({
      plan: 'max',
      windows: [
        { name: '5-hour', usedPercent: 12, startsAt: '2026-11-16T13:00:00.000Z', resetsAt: '2026-11-16T18:00:00.000Z' },
        { name: 'Week', usedPercent: 65, startsAt: '2026-11-12T12:00:00.000Z', resetsAt: '2026-11-19T12:00:00.000Z' },
        { name: 'Fable', usedPercent: 40, startsAt: '2026-11-12T12:00:00.000Z', resetsAt: '2026-11-19T12:00:00.000Z' },
      ],
    });
  });

  test('leaves out a limit the plan does not have', async () => {
    fakeClaude(answer({ subscription_type: 'max', rate_limits: { five_hour: null, seven_day: window(65) } }));
    expect((await claudeUsageReader()())?.windows.map((each) => each.name)).toEqual(['Week']);
  });

  test('has no usage to give on a login without plan limits', async () => {
    fakeClaude(answer({ subscription_type: null, rate_limits: null }));
    expect(await claudeUsageReader()()).toBeNull();
  });

  test("fails with Claude Code's own words", async () => {
    const refused = { subtype: 'error', request_id: 'usage', error: 'get_usage is not supported in this context' };
    fakeClaude(JSON.stringify({ type: 'control_response', response: refused }));
    expect(claudeUsageReader()()).rejects.toThrow('get_usage is not supported in this context');
    fakeClaude('Not logged in · Please run /login', 1);
    expect(claudeUsageReader()()).rejects.toThrow('Claude Code did not tell its usage: Not logged in');
  });
});

describe('the usage on the server', () => {
  test('reads it at once, tells the pages when it moved, and keeps it through a failed reading', async () => {
    const store = testStore();
    const readings: Array<ClaudeUsage | Error> = [USAGE, USAGE, new Error('Claude Code did not answer')];
    let notified = 0;
    const changes: ChangeHub = { notify: () => notified++, subscribe: () => () => {}, stop: () => {} };
    const read = async () => {
      const next = readings.shift() ?? USAGE;
      if (next instanceof Error) throw next;
      return next;
    };
    let runs = 0;
    const watch = watchUsage(store, read, changes, () => runs++, 5);
    try {
      await until(() => runs >= 4); // a reading after the failed one
      expect(watch.latest()).toEqual(USAGE);
      expect(notified).toBe(1);
      const problems = listJournal(store, { problemsOnly: true, source: 'usage', limit: 5 });
      expect(problems.map((entry) => [entry.title, entry.detail])).toEqual([
        ['Could not read the Claude usage', 'Claude Code did not answer'],
      ]);
    } finally {
      watch.stop();
    }
  });

  test('serves the last reading, and lists its loop on the Journal page', async () => {
    const server = startServer({ store: testStore(), port: 0, usage: async () => USAGE });
    try {
      await Bun.sleep(20);
      expect(await (await fetch(`${server.url}/api/usage`)).json()).toEqual(USAGE);
      const journal = (await (await fetch(`${server.url}/api/journal`)).json()) as JournalPage;
      expect(journal.loops.find((loop) => loop.name === 'Claude usage')?.state).toBe('Week 65% used');
    } finally {
      await server.stop();
    }
    const off = startServer({ store: testStore(), port: 0 });
    try {
      expect(await (await fetch(`${off.url}/api/usage`)).json()).toBeNull();
    } finally {
      await off.stop();
    }
  });

  test('says nothing in the list of loops before a reading', () => {
    expect(usageState(null)).toBe('');
  });
});

// A claude that logs its arguments, what it reads and its API key, and prints the output with the code.
function fakeClaude(output: string, code = 0): string {
  const dir = tempDir();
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
echo "$@" >> "$dir/args"
cat > "$dir/stdin"
echo "key=$ANTHROPIC_API_KEY" >> "$dir/env"
read -r code < "$dir/code"
if [ "$code" = 0 ]; then cat "$dir/output"; else cat "$dir/output" >&2; fi
exit "$code"
`);

function answer(response: object): string {
  return JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'usage', response } });
}

function window(utilization: number) {
  return { utilization, resets_at: RESET, limit_dollars: null };
}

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
