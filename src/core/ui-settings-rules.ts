import { DEFAULT_TINT_SETTINGS, type TintSettings } from './tint-rules';
import type { AgentLaunch } from './types';

// What the pages remember of the owner from one visit to the next. The server keeps it, not the browser: a browser
// keeps what a page stores per port, and the server takes another port when its own is taken.
export interface UiSettings {
  theme: ThemeChoice;
  hidePrivate: boolean; // nothing of a private app reaches the screen, for screenshots
  agent: AgentLaunch; // the model and effort chosen last to launch an agent: the launchers start from it
}

export const THEMES = ['system', 'light', 'dark'] as const;
export type ThemeChoice = (typeof THEMES)[number];

export const DEFAULT_UI_SETTINGS: UiSettings = {
  theme: 'system',
  hidePrivate: false,
  agent: { model: 'claude-opus-5-5', effort: 'high' },
};

// What a page needs before it draws, so that it opens in its theme and color, private apps hidden if they are.
export interface PageBoot {
  ui: UiSettings;
  tint: TintSettings;
}

export const DEFAULT_PAGE_BOOT: PageBoot = { ui: DEFAULT_UI_SETTINGS, tint: DEFAULT_TINT_SETTINGS };
