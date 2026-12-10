import { describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTintSettings, tintSettings } from '../src/core/tint';
import type { Tint } from '../src/core/tint-rules';
import { tempDir } from './helpers';

const CORAL: Tint = { hue: 20, lightness: 0.62, chroma: 0.16 };

describe('the tint chosen in Settings', () => {
  test('is the color of Stripbay until one is chosen', () => {
    expect(tintSettings(tempDir())).toEqual({ preset: 'petrol', custom: null });
  });

  test('is the preset set', () => {
    const home = tempDir();
    expect(setTintSettings(home, { preset: 'sage', custom: null })).toEqual({ preset: 'sage', custom: null });
    expect(tintSettings(home)).toEqual({ preset: 'sage', custom: null });
  });

  test('keeps the custom tint while a preset is shown', () => {
    const home = tempDir();
    expect(setTintSettings(home, { preset: null, custom: CORAL })).toEqual({ preset: null, custom: CORAL });
    expect(setTintSettings(home, { preset: 'butter', custom: CORAL })).toEqual({ preset: 'butter', custom: CORAL });
    expect(tintSettings(home)).toEqual({ preset: 'butter', custom: CORAL });
  });

  test('falls back to the color of Stripbay for what it cannot read', () => {
    const home = tempDir();
    writeFileSync(join(home, '.env'), 'TINT=mauve\nTINT_CUSTOM=20,0.62\n');
    expect(tintSettings(home)).toEqual({ preset: 'petrol', custom: null });
    writeFileSync(join(home, '.env'), 'TINT=custom\nTINT_CUSTOM=20,2,0.16\n');
    expect(tintSettings(home)).toEqual({ preset: 'petrol', custom: null });
  });

  test('leaves the other settings of the file alone', async () => {
    const home = tempDir();
    writeFileSync(join(home, '.env'), 'TERMINAL_APP=ghostty\n');
    setTintSettings(home, { preset: null, custom: CORAL });
    expect(await Bun.file(join(home, '.env')).text()).toBe(
      'TERMINAL_APP=ghostty\nTINT=custom\nTINT_CUSTOM=20,0.62,0.16\n',
    );
  });
});
