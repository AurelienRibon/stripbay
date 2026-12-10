// The tint of Stripbay: the color of its sidebar, in oklch, where a lightness means the same for every hue. The dark
// theme takes its darkest shades.
export interface Tint {
  hue: number; // 0 to 360
  lightness: number; // MIN_LIGHTNESS to MAX_LIGHTNESS
  chroma: number; // 0 to MAX_CHROMA
}

export interface TintPreset {
  key: string;
  name: string;
  tint: Tint;
}

export const MIN_LIGHTNESS = 0.14;
export const MAX_LIGHTNESS = 0.985;
export const MAX_CHROMA = 0.2;

// The first one is the color of Stripbay, until another one is picked.
export const TINT_PRESETS = [
  { key: 'petrol', name: 'Petrol', tint: { hue: 219, lightness: 0.3, chroma: 0.055 } },
  { key: 'butter', name: 'Butter', tint: { hue: 96, lightness: 0.955, chroma: 0.065 } },
  { key: 'forest', name: 'Forest', tint: { hue: 160, lightness: 0.3, chroma: 0.06 } },
  { key: 'sage', name: 'Sage', tint: { hue: 150, lightness: 0.93, chroma: 0.04 } },
  { key: 'lavender', name: 'Lavender', tint: { hue: 295, lightness: 0.93, chroma: 0.037 } },
  { key: 'sky', name: 'Sky', tint: { hue: 240, lightness: 0.93, chroma: 0.037 } },
  { key: 'peach', name: 'Peach', tint: { hue: 55, lightness: 0.93, chroma: 0.041 } },
  { key: 'sunflower', name: 'Sunflower', tint: { hue: 96, lightness: 0.9, chroma: 0.15 } },
] as const satisfies readonly TintPreset[];

export type TintKey = (typeof TINT_PRESETS)[number]['key'];

export const DEFAULT_PRESET = TINT_PRESETS[0];

// The tint chosen in Settings (GET and PUT /api/settings/tint): a preset, or the one tint of the owner's own, which
// stays his while a preset is shown.
export interface TintSettings {
  preset: TintKey | null; // null shows the custom tint
  custom: Tint | null;
}

export const DEFAULT_TINT_SETTINGS: TintSettings = { preset: DEFAULT_PRESET.key, custom: null };

export function tintPreset(key: string | null): (typeof TINT_PRESETS)[number] | undefined {
  return TINT_PRESETS.find((preset) => preset.key === key);
}

// The tint the settings show.
export function shownTint({ preset, custom }: TintSettings): Tint {
  if (preset === null) return custom ?? DEFAULT_PRESET.tint;
  return (tintPreset(preset) ?? DEFAULT_PRESET).tint;
}

export function isTint(tint: Tint): boolean {
  return (
    within(tint.hue, 0, 360) &&
    within(tint.lightness, MIN_LIGHTNESS, MAX_LIGHTNESS) &&
    within(tint.chroma, 0, MAX_CHROMA)
  );
}

function within(value: number, min: number, max: number): boolean {
  return Number.isFinite(value) && value >= min && value <= max;
}
