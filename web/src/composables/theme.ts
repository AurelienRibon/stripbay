import { computed, ref, watchEffect } from 'vue';
import { THEMES, type ThemeChoice } from '../../../src/core/ui-settings-rules';
import { saveUiSettings, uiSettings } from './ui-settings';

// `?theme=dark` forces a theme for this page load without saving it (screenshots, quick checks), until the owner
// picks one.
const forced = ref(urlTheme());

export const theme = computed(() => forced.value ?? uiSettings.value.theme);

export function setTheme(choice: ThemeChoice): void {
  forced.value = null;
  saveUiSettings({ theme: choice });
}

// light-dark() tokens follow color-scheme, so forcing a theme is a data attribute on <html>.
export function applyTheme(): void {
  watchEffect(() => {
    const root = document.documentElement;
    if (theme.value === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme.value;
  });
}

function urlTheme(): ThemeChoice | null {
  const asked = new URLSearchParams(location.search).get('theme');
  return THEMES.find((known) => known === asked) ?? null;
}
