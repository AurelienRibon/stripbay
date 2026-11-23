import { hookSettings } from './hooks';

// The value of `--settings` for a session Docket starts in auto mode: its hooks reach the Docket server at
// `serverUrl`, and the permissions the owner gave the agents of its app are rules of auto mode, next to the default
// ones. Its classifier reads them as configuration, which it does not read from the files of a project, nor take
// from the conversation.
export function sessionSettings(serverUrl: string, permissions: string[]): string {
  const autoMode = permissions.length ? { autoMode: { allow: [DEFAULT_RULES, ...permissions] } } : {};
  return JSON.stringify({ ...hookSettings(serverUrl), ...autoMode });
}

// Where Claude Code splices in its own rules: without it, the list would replace them.
const DEFAULT_RULES = '$defaults';
