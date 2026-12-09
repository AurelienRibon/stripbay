import { describe, expect, test } from 'bun:test';
import { DEFAULT_PRESET, TINT_PRESETS } from '../src/core/tint-rules';
import { fitTint, tintHex, tintIsDark } from '../web/src/lib/tint';

describe('the tint of the sidebar', () => {
  test('the color of Stripbay is the first preset', () => {
    expect(TINT_PRESETS[0]).toBe(DEFAULT_PRESET);
    expect(tintHex(DEFAULT_PRESET.tint)).toBe('#003440');
  });

  test('every preset fits the screen as it is, under a name of its own', () => {
    for (const preset of TINT_PRESETS) expect(fitTint(preset.tint)).toBe(preset.tint);
    expect(new Set(TINT_PRESETS.map((preset) => preset.key)).size).toBe(TINT_PRESETS.length);
  });

  test('a tint no screen can show loses chroma, not its hue nor its lightness', () => {
    const fitted = fitTint({ hue: 96, lightness: 0.3, chroma: 0.2 });
    expect(fitted).toMatchObject({ hue: 96, lightness: 0.3 });
    expect(fitted.chroma).toBeLessThan(0.08);
    expect(fitted.chroma).toBeGreaterThan(0.04);
  });

  test('a grey is the same on the three channels', () => {
    expect(tintHex({ hue: 219, lightness: 1, chroma: 0 })).toBe('#ffffff');
    expect(tintHex({ hue: 219, lightness: 0, chroma: 0 })).toBe('#000000');
  });

  test('the ink of the sidebar turns light where it reads better than the dark one', () => {
    const dark = TINT_PRESETS.filter((preset) => tintIsDark(preset.tint)).map((preset) => preset.key);
    expect(dark).toEqual(['petrol', 'forest']);
    expect(tintIsDark({ hue: 20, lightness: 0.62, chroma: 0.16 })).toBe(false);
    expect(tintIsDark({ hue: 20, lightness: 0.5, chroma: 0.16 })).toBe(true);
  });
});
