import { join } from 'node:path';
import { readAgentSetting, writeAgentSetting, type AgentSetting } from './agent-setting';
import { envFileValue, setEnvFileValue } from './config';
import { tintSettings } from './tint';
import { DEFAULT_UI_SETTINGS, THEMES, type PageBoot, type UiSettings } from './ui-settings-rules';

// The settings of the pages, kept in <home>/.env with the other settings. What cannot be read there falls back to
// the default.
export function uiSettings(home: string): UiSettings {
  const theme = THEMES.find((known) => known === envFileValue(envFile(home), THEME));
  return {
    theme: theme ?? DEFAULT_UI_SETTINGS.theme,
    hidePrivate: envFileValue(envFile(home), HIDE_PRIVATE) === 'true',
    agent: readAgentSetting(home, LAST_AGENT),
  };
}

// Sets the ones given, and leaves the others as they are.
export function setUiSettings(home: string, patch: Partial<UiSettings>): UiSettings {
  if (patch.theme !== undefined) setEnvFileValue(envFile(home), THEME, patch.theme);
  if (patch.hidePrivate !== undefined) setEnvFileValue(envFile(home), HIDE_PRIVATE, String(patch.hidePrivate));
  if (patch.agent !== undefined) writeAgentSetting(home, LAST_AGENT, patch.agent);
  return uiSettings(home);
}

export function pageBoot(home: string): PageBoot {
  return { ui: uiSettings(home), tint: tintSettings(home) };
}

const THEME = 'THEME';
const HIDE_PRIVATE = 'HIDE_PRIVATE';
const LAST_AGENT: AgentSetting = {
  model: 'LAST_AGENT_MODEL',
  effort: 'LAST_AGENT_EFFORT',
  fallback: DEFAULT_UI_SETTINGS.agent,
};

function envFile(home: string): string {
  return join(home, '.env');
}
