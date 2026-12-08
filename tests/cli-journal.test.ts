import { describe, expect, test } from 'bun:test';
import { parseSince } from '../src/cli/stripbay-journal';
import { USER } from '../src/core/context';
import { recordJournal, type JournalNote } from '../src/core/stripbay-journal';
import { createTicket } from '../src/core/tickets';
import { runCli, testStore } from './helpers';

describe.concurrent('stripbay journal', () => {
  test('prints the latest entries oldest first, a problem with the start of its detail', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Chart' }, USER);
    const detail = Array.from({ length: 8 }, (_, n) => `line ${n + 1}`).join('\n');
    recordJournal(store, { source: 'prs', kind: 'action', title: 'PR #7 merged', detail: 'url', ticketId: id });
    const failed: JournalNote = {
      source: 'agents',
      kind: 'problem',
      title: `Agent not launched on ${id}`,
      detail,
      ticketId: id,
    };
    recordJournal(store, failed);
    recordJournal(store, failed);

    const { stdout, code } = await runCli(store.home, ['journal']);
    expect(code).toBe(0);
    const lines = stdout.trimEnd().split('\n');
    expect(lines[0]).toMatch(
      new RegExp(`^#\\d+ \\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d action  prs       PR #7 merged \\(${id}\\)$`),
    );
    expect(lines[1]).toMatch(
      new RegExp(`problem agents    Agent not launched on ${id} \\(x2 since \\d\\d:\\d\\d:\\d\\d\\)$`),
    );
    expect(lines.slice(2, 9)).toEqual([
      '    line 1',
      '    line 2',
      '    line 3',
      '    line 4',
      '    line 5',
      '    line 6',
      expect.stringMatching(/^ {4}\.\.\. stripbay journal \d+ for the rest$/),
    ]);
    expect(stdout).not.toContain('    url'); // an action's detail is left for stripbay journal <entry>
    expect(lines.at(-1)).toBe('2 entries, oldest first. stripbay journal <entry> prints one in full.');
  });

  test('filters problems and a source, and prints one entry in full', async () => {
    const store = testStore();
    recordJournal(store, { source: 'update', kind: 'action', title: 'Built the UI' });
    recordJournal(store, { source: 'update', kind: 'problem', title: 'Update blocked', detail: 'a\nb\nc\nd\ne\nf\ng' });
    recordJournal(store, { source: 'backup', kind: 'problem', title: 'Backup failed' });

    const run = (args: string[]) => runCli(store.home, args);
    const [problems, json, bad, unknown, quiet] = await Promise.all([
      run(['journal', '--problems', '--source', 'update']),
      run(['journal', '--json', '--limit', '1']),
      run(['journal', '--source', 'nope']),
      run(['journal', '999']),
      run(['journal', '--since', '1h', '--problems', '--source', 'agents']),
    ]);
    expect(problems.stdout).toContain('Update blocked');
    expect(problems.stdout).not.toContain('Built the UI');
    expect(problems.stdout).not.toContain('Backup failed');

    const [latest] = JSON.parse(json.stdout);
    const full = (await run(['journal', `#${latest.id - 1}`])).stdout;
    expect(full.trimEnd().split('\n').slice(1)).toEqual([
      '    a',
      '    b',
      '    c',
      '    d',
      '    e',
      '    f',
      '    g',
    ]);

    expect(bad.code).toBe(1);
    expect(bad.stderr).toContain('Invalid source "nope"');
    expect(unknown.stderr).toContain('Journal entry #999 not found');
    expect(quiet.stdout).toBe('Nothing in the journal for these filters.\n');
  });

  test('reads since a while ago, a time today or a date', () => {
    const now = new Date(2026, 10, 16, 15, 42, 10);
    expect(parseSince('30m', now)).toBe(new Date(2026, 10, 16, 15, 12, 10).toISOString());
    expect(parseSince('6h', now)).toBe(new Date(2026, 10, 16, 9, 42, 10).toISOString());
    expect(parseSince('2d', now)).toBe(new Date(2026, 10, 14, 15, 42, 10).toISOString());
    expect(parseSince('9:05', now)).toBe(new Date(2026, 10, 16, 9, 5).toISOString());
    expect(parseSince('2026-11-15', now)).toBe(new Date(2026, 10, 15).toISOString());
    expect(() => parseSince('yesterday', now)).toThrow('Invalid --since "yesterday"');
  });
});
