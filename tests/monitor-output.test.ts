import { describe, expect, test } from 'bun:test';
import { monitorParts } from '../src/cli/monitor-output';

describe('monitor output', () => {
  test('leaves a short text as it is', () => {
    expect(monitorParts('STORM-1 comment: Keep the old icon\n    → Do it')).toEqual([
      'STORM-1 comment: Keep the old icon\n    → Do it',
    ]);
  });

  test('folds a long line at a space, each line indented as the first', () => {
    const [part = ''] = monitorParts(`    ${'word '.repeat(8).trim()}`, 22);
    expect(part.split('\n')).toEqual(['    word word word', '    word word word', '    word word']);
    expect(monitorParts('x'.repeat(50), 20)).toEqual([`${'x'.repeat(20)}\n${'x'.repeat(20)}\n${'x'.repeat(10)}`]);
  });

  test('prints a long text in parts a monitor delivers whole, each saying that another follows', () => {
    const lines = Array.from({ length: 30 }, (_, index) => `line ${index} ${'y'.repeat(40)}`);
    const parts = monitorParts(lines.join('\n'), 480, 700);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(700);
    expect(parts[0]).toEndWith(
      `(part 1 of ${parts.length}: the rest follows in the next notification, read it all before you act)`,
    );
    const delivered = parts.flatMap((part) => part.split('\n')).filter((line) => !line.startsWith('(part '));
    expect(delivered).toEqual(lines);
  });
});
