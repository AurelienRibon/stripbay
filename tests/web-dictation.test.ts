import { describe, expect, test } from 'bun:test';
import { withDictation } from '../web/src/lib/dictation';
import { encodeWav } from '../web/src/lib/wav';

describe('dictation', () => {
  test('lands at the caret, a space apart from the words around it', () => {
    expect(withDictation('', 0, 0, 'Bonjour')).toEqual({ value: 'Bonjour', caret: 7 });
    expect(withDictation('Fix the chart', 13, 13, 'on phones')).toEqual({
      value: 'Fix the chart on phones',
      caret: 23,
    });
    expect(withDictation('Fix chart', 4, 4, 'the')).toEqual({ value: 'Fix the chart', caret: 7 });
    expect(withDictation('Fix it.', 6, 6, 'now')).toEqual({ value: 'Fix it now.', caret: 10 });
    expect(withDictation('Line\n', 5, 5, 'next')).toEqual({ value: 'Line\nnext', caret: 9 });
  });

  test('takes the place of the selection', () => {
    expect(withDictation('Fix the bar now', 8, 11, 'chart')).toEqual({ value: 'Fix the chart now', caret: 13 });
  });

  test('leaves as a 16-bit mono WAV file, samples clamped', () => {
    const wav = new DataView(encodeWav(new Float32Array([0, 1, -1, 2]), 16_000));
    const text = (offset: number) => String.fromCharCode(...new Uint8Array(wav.buffer, offset, 4));
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(wav.byteLength).toBe(44 + 8);
    expect(wav.getUint32(4, true)).toBe(wav.byteLength - 8);
    expect([wav.getUint16(22, true), wav.getUint32(24, true), wav.getUint16(34, true)]).toEqual([1, 16_000, 16]);
    expect([0, 1, 2, 3].map((index) => wav.getInt16(44 + index * 2, true))).toEqual([0, 32767, -32768, 32767]);
  });
});
