import { join } from 'node:path';
import { apiKeyHint, checkedApiKey, envFileValue, setEnvFileValue } from './config';
import type { GeneralPatch, GeneralSettings } from './types';

// What Docket as a whole runs on: the Anthropic key of its own calls to Claude (Sonnet rewrites new tickets, Haiku
// names their branches). It lives in <home>/.env with the other settings, read at each call, so a change applies at
// once.

const ANTHROPIC_KEY = 'ANTHROPIC_API_KEY';

export function generalSettings(home: string): GeneralSettings {
  return { anthropicKeyHint: apiKeyHint(anthropicApiKey(home)) };
}

export function updateGeneralSettings(home: string, patch: GeneralPatch): GeneralSettings {
  const { anthropicApiKey: key } = patch;
  setEnvFileValue(envFile(home), ANTHROPIC_KEY, key === null ? null : checkedApiKey(key, 'Anthropic'));
  return generalSettings(home);
}

// Read from <home>/.env only, never from the environment: an exported ANTHROPIC_API_KEY would also switch Claude
// Code to that key.
export function anthropicApiKey(home: string): string | null {
  return envFileValue(envFile(home), ANTHROPIC_KEY);
}

function envFile(home: string): string {
  return join(home, '.env');
}
