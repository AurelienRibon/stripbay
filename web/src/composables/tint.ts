import { computed, ref, watchEffect } from 'vue';
import { DEFAULT_PRESET, fitTint, TINT_PRESETS, tintHex, tintIsDark, type Tint } from '../lib/tint';

// The tint picked in Settings, kept in this browser like the theme: a preset, or the one tint of the owner's own,
// which stays his while a preset is shown.
interface TintChoice {
  preset: string | null; // the key of a preset, null for the custom tint
  custom: Tint | null;
}

const STORAGE_KEY = 'stripbay-tint';

const choice = ref<TintChoice>(storedChoice());

export const tintPreset = computed(() => choice.value.preset);
export const customTint = computed(() => choice.value.custom);
export const tint = computed(() => fitTint(chosenTint(choice.value)));
export const darkSidebar = computed(() => tintIsDark(tint.value));

export function pickPreset(key: string): void {
  save({ ...choice.value, preset: key });
}

// Shows the custom tint. A new one replaces it; with none yet, it starts from the tint shown.
export function pickCustom(custom: Tint = choice.value.custom ?? tint.value): void {
  save({ preset: null, custom });
}

// The tokens derive the sidebar and the dark theme from these three, see tokens.css. `stripbayTheme()` in the
// console of the page gives the tint shown, to make a preset of it.
export function applyTint(): void {
  watchEffect(() => {
    const { style } = document.documentElement;
    style.setProperty('--tint-h', String(tint.value.hue));
    style.setProperty('--tint-l', String(tint.value.lightness));
    style.setProperty('--tint-c', String(tint.value.chroma));
  });
  window.stripbayTheme = exportedTheme;
}

declare global {
  interface Window {
    stripbayTheme?: () => string;
  }
}

function exportedTheme(): string {
  const { hue, lightness, chroma } = tint.value;
  const rounded = { hue: Math.round(hue), lightness: round(lightness), chroma: round(chroma) };
  return JSON.stringify({ ...rounded, hex: tintHex(tint.value) });
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function chosenTint({ preset, custom }: TintChoice): Tint {
  if (preset === null) return custom ?? DEFAULT_PRESET.tint;
  return (TINT_PRESETS.find((candidate) => candidate.key === preset) ?? DEFAULT_PRESET).tint;
}

function save(next: TintChoice): void {
  choice.value = next;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

function storedChoice(): TintChoice {
  const fallback = { preset: DEFAULT_PRESET.key, custom: null };
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!isRecord(stored)) return fallback;
    const custom = parseTint(stored.custom);
    const preset = typeof stored.preset === 'string' ? stored.preset : null;
    return preset === null && !custom ? fallback : { preset, custom };
  } catch {
    return fallback;
  }
}

function parseTint(value: unknown): Tint | null {
  if (!isRecord(value)) return null;
  const { hue, lightness, chroma } = value;
  if (typeof hue !== 'number' || typeof lightness !== 'number' || typeof chroma !== 'number') return null;
  return { hue, lightness, chroma };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
