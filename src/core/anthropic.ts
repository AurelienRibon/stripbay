import { join } from 'node:path';
import { apiKeyHint, checkedApiKey, envFileValue, setEnvFileValue } from './config';
import type { AnthropicPatch, AnthropicSettings } from './types';

// The Anthropic key of Stripbay's own calls to Claude: Sonnet rewrites new tickets and detects their type and
// priority, and explains the calls auto mode refuses the agents, Haiku names their branches. It lives in <home>/.env with the other settings, read at each call, so a
// change applies at once.

const ANTHROPIC_KEY = 'ANTHROPIC_API_KEY';

export function anthropicSettings(home: string): AnthropicSettings {
  return { anthropicKeyHint: apiKeyHint(anthropicApiKey(home)) };
}

export function updateAnthropicSettings(home: string, patch: AnthropicPatch): AnthropicSettings {
  const { anthropicApiKey: key } = patch;
  setEnvFileValue(envFile(home), ANTHROPIC_KEY, key === null ? null : checkedApiKey(key, 'Anthropic'));
  return anthropicSettings(home);
}

// Read from <home>/.env only, never from the environment: an exported ANTHROPIC_API_KEY would also switch Claude
// Code to that key.
export function anthropicApiKey(home: string): string | null {
  return envFileValue(envFile(home), ANTHROPIC_KEY);
}

function envFile(home: string): string {
  return join(home, '.env');
}
