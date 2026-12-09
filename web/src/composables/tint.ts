import { computed, ref, watch, watchEffect } from 'vue';
import {
  DEFAULT_TINT_SETTINGS,
  isTint,
  shownTint,
  tintPreset,
  type Tint,
  type TintKey,
  type TintSettings,
} from '../../../src/core/tint-rules';
import { fetchTintSettings, updateTintSettings } from '../lib/api';
import { fitTint, tintHex, tintIsDark } from '../lib/tint';
import { revision } from './live';
import { attempt } from './toast';

// The tint chosen in Settings, a setting of the server every page shares. The last one known is kept in the browser
// too: the page opens in its color, before the server answers.
const CACHE_KEY = 'stripbay-tint';

const settings = ref<TintSettings>(cachedSettings() ?? DEFAULT_TINT_SETTINGS);
let unsaved: TintSettings | null = null; // the latest choice the server does not have yet
let saving = false;
let edits = 0;

export const shownPreset = computed(() => settings.value.preset);
export const customTint = computed(() => settings.value.custom);
export const tint = computed(() => fitTint(shownTint(settings.value)));
export const darkSidebar = computed(() => tintIsDark(tint.value));

export function pickPreset(key: TintKey): void {
  void save({ ...settings.value, preset: key });
}

// Shows the custom tint. A new one replaces it; with none yet, it starts from the tint shown.
export function pickCustom(custom: Tint = settings.value.custom ?? tint.value): void {
  void save({ preset: null, custom });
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
  watch(revision, () => void refresh(), { immediate: true });
  window.stripbayTheme = exportedTheme;
}

declare global {
  interface Window {
    stripbayTheme?: () => string;
  }
}

// Shown at once, then saved. While a slider moves, one save runs at a time and the next one sends the latest choice.
async function save(next: TintSettings): Promise<void> {
  show(next);
  edits++;
  unsaved = next;
  if (saving) return;
  saving = true;
  while (unsaved) {
    const sending = unsaved;
    unsaved = null;
    await attempt(() => updateTintSettings(sending));
  }
  saving = false;
}

// Takes the settings of the server, changed from another page or not: never over a choice made meanwhile.
async function refresh(): Promise<void> {
  const asked = edits;
  const fetched = await fetchTintSettings().catch(() => null);
  if (fetched && !saving && asked === edits) show(fetched);
}

function show(next: TintSettings): void {
  settings.value = next;
  localStorage.setItem(CACHE_KEY, JSON.stringify(next));
}

function exportedTheme(): string {
  const { hue, lightness, chroma } = tint.value;
  const rounded = { hue: Math.round(hue), lightness: round(lightness), chroma: round(chroma) };
  return JSON.stringify({ ...rounded, hex: tintHex(tint.value) });
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function cachedSettings(): TintSettings | null {
  try {
    const cached: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
    if (!isRecord(cached)) return null;
    const custom = cachedTint(cached.custom);
    const preset = tintPreset(typeof cached.preset === 'string' ? cached.preset : null)?.key ?? null;
    return preset === null && !custom ? null : { preset, custom };
  } catch {
    return null;
  }
}

function cachedTint(value: unknown): Tint | null {
  if (!isRecord(value)) return null;
  const { hue, lightness, chroma } = value;
  if (typeof hue !== 'number' || typeof lightness !== 'number' || typeof chroma !== 'number') return null;
  const cached = { hue, lightness, chroma };
  return isTint(cached) ? cached : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
