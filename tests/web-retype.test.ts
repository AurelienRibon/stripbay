import { describe, expect, test } from 'bun:test';
import { retyping } from '../web/src/lib/retype';

describe('retyping a title', () => {
  test('erases the old title from its end, pauses on an empty line, then types the new one in', () => {
    const [from, to] = ['fix chart', 'Chart switch no longer glitches'];
    const shown = Array.from({ length: 150 }, (_, i) => retyping(from, to)(i * 10));
    const texts = shown.filter((text) => text !== null);
    const erasing = texts.slice(0, texts.indexOf(''));
    const typing = texts.slice(texts.lastIndexOf('') + 1);
    expect(erasing[0]).toBe(from);
    expect(erasing.every((text, i) => from.startsWith(text) && text.length <= (erasing[i - 1] ?? text).length)).toBe(
      true,
    );
    expect(typing.every((text, i) => to.startsWith(text) && text.length >= (typing[i - 1] ?? text).length)).toBe(true);
    expect(typing.at(-1)).toBe(to);
    expect(shown.slice(texts.length).every((text) => text === null)).toBe(true);
  });

  test('a long line is over in about a second, what a row cuts off is neither erased nor typed', () => {
    const frame = retyping('word '.repeat(150), 'Short title');
    expect(frame(0)).toHaveLength(90);
    expect(frame(1200)).toBeNull();
  });

  test('a line that wraps plays whole, as fast', () => {
    const [from, to] = ['word '.repeat(150), 'long '.repeat(40)];
    const frame = retyping(from, to, Infinity);
    expect(frame(0)).toBe(from);
    expect(to.startsWith(frame(1100) ?? '')).toBe(true);
    expect(frame(1100)?.length).toBeGreaterThan(190);
    expect(frame(1200)).toBeNull();
  });

  test('never shows half an emoji', () => {
    expect(retyping('🚀🚀🚀', 'ok')(15)).toBe('🚀🚀');
  });
});
