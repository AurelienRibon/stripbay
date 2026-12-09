import { join } from 'node:path';
import { envFileValue, setEnvFileValue } from './config';
import { DEFAULT_PRESET, isTint, tintPreset, type Tint, type TintSettings } from './tint-rules';

// The tint chosen in Settings, kept in <home>/.env with the other settings: the preset shown or `custom`, and the
// custom tint as `hue,lightness,chroma`.
const SHOWN = 'TINT';
const CUSTOM = 'TINT_CUSTOM';
const CUSTOM_SHOWN = 'custom';

// A preset no longer offered, or a custom tint that cannot be read, falls back to the color of Stripbay.
export function tintSettings(home: string): TintSettings {
  const custom = readTint(envFileValue(envFile(home), CUSTOM));
  const shown = envFileValue(envFile(home), SHOWN);
  if (shown === CUSTOM_SHOWN && custom) return { preset: null, custom };
  return { preset: (tintPreset(shown) ?? DEFAULT_PRESET).key, custom };
}

export function setTintSettings(home: string, settings: TintSettings): TintSettings {
  const { custom } = settings;
  setEnvFileValue(envFile(home), SHOWN, settings.preset ?? CUSTOM_SHOWN);
  setEnvFileValue(envFile(home), CUSTOM, custom && [custom.hue, custom.lightness, custom.chroma].join(','));
  return tintSettings(home);
}

function readTint(written: string | null): Tint | null {
  const [hue, lightness, chroma, ...rest] = (written ?? '').split(',').map(Number);
  if (hue === undefined || lightness === undefined || chroma === undefined || rest.length) return null;
  const tint = { hue, lightness, chroma };
  return isTint(tint) ? tint : null;
}

function envFile(home: string): string {
  return join(home, '.env');
}
