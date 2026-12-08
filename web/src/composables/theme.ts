import { ref, watchEffect } from 'vue';

export type ThemeChoice = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'stripbay-theme';

// `?theme=dark` forces a theme for this page load without saving it (screenshots, quick checks).
export const theme = ref<ThemeChoice>(urlTheme() ?? storedTheme());

export function setTheme(choice: ThemeChoice): void {
  theme.value = choice;
  localStorage.setItem(STORAGE_KEY, choice);
}

// light-dark() tokens follow color-scheme, so forcing a theme is a data attribute on <html>.
export function applyTheme(): void {
  watchEffect(() => {
    const root = document.documentElement;
    if (theme.value === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme.value;
  });
}

function storedTheme(): ThemeChoice {
  return parseTheme(localStorage.getItem(STORAGE_KEY)) ?? 'system';
}

function urlTheme(): ThemeChoice | null {
  return parseTheme(new URLSearchParams(location.search).get('theme'));
}

function parseTheme(value: string | null): ThemeChoice | null {
  return value === 'system' || value === 'light' || value === 'dark' ? value : null;
}
