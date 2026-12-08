import { hookSettings } from './hooks';

// The value of `--settings` for a session Stripbay starts in auto mode: its hooks reach the Stripbay server at
// `serverUrl`, and the instructions the owner gives the agents of its app are a rule of auto mode, next to the
// default ones. Its classifier reads them as configuration, so that what they allow is allowed: a permission
// written in the conversation, the ticket included, would not count, nor one in the files of a project.
export function sessionSettings(serverUrl: string, instructions: string): string {
  const autoMode = instructions ? { autoMode: { allow: [DEFAULT_RULES, `${OWNER_RULE}\n\n${instructions}`] } } : {};
  return JSON.stringify({ ...hookSettings(serverUrl), ...autoMode });
}

// Where Claude Code splices in its own rules: without it, the list would replace them.
const DEFAULT_RULES = '$defaults';

// The instructions also tell how to work: only what they allow is an exception to the rules that block.
const OWNER_RULE = 'Project instructions of the user: the actions they explicitly allow are allowed.';
