import { computed, ref, watch, watchEffect } from 'vue';
import { shownTint, type Tint, type TintKey, type TintSettings } from '../../../src/core/tint-rules';
import { fetchTintSettings, updateTintSettings } from '../lib/api';
import { boot } from '../lib/boot';
import { fitTint, tintHex, tintIsDark } from '../lib/tint';
import { revision } from './live';
import { attempt } from './toast';

// The tint chosen in Settings, a setting of the server every page shares, there when the page opens.
const settings = ref<TintSettings>(boot.tint);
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
  settings.value = next;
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
  if (fetched && !saving && asked === edits) settings.value = fetched;
}

function exportedTheme(): string {
  const { hue, lightness, chroma } = tint.value;
  const rounded = { hue: Math.round(hue), lightness: round(lightness), chroma: round(chroma) };
  return JSON.stringify({ ...rounded, hex: tintHex(tint.value) });
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
