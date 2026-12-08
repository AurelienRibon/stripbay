import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { StripbayError } from '../core/errors';

// The Claude Code Stripbay runs: $STRIPBAY_CLAUDE, else `claude` in PATH, else where its installers put it (a
// LaunchAgent has a bare PATH).
export function claudeBinary(): string {
  const binary = process.env.STRIPBAY_CLAUDE || Bun.which('claude') || KNOWN_PATHS.find((path) => existsSync(path));
  if (!binary)
    throw new StripbayError('failed', 'Claude Code (claude) is not installed: Stripbay launches agents with it');
  return binary;
}

// Only what Claude Code needs to find the owner's login: an API key in the environment would be billed instead
// of the plan, and hides its limits.
export function claudeEnv(): Record<string, string | undefined> {
  const { HOME, PATH, USER, LANG, CLAUDE_CONFIG_DIR } = process.env;
  return { HOME, PATH, USER, LANG, CLAUDE_CONFIG_DIR };
}

const KNOWN_PATHS = [join(homedir(), '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
