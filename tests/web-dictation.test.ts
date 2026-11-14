import { describe, expect, test } from 'bun:test';
import { recordingName, withDictation } from '../web/src/lib/dictation';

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

  test('leaves under a name that says what the browser recorded', () => {
    expect(recordingName('audio/webm;codecs=opus')).toBe('dictation.webm');
    expect(recordingName('audio/mp4')).toBe('dictation.m4a');
    expect(recordingName('audio/ogg; codecs=opus')).toBe('dictation.ogg');
    expect(recordingName('')).toBe('dictation.webm');
  });
});
