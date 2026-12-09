import { readAgentSetting, writeAgentSetting, type AgentSetting } from './agent-setting';
import type { AgentLaunch } from './types';

// The agent the command line starts on a ticket, now (`stripbay launch`) or at a set time (`--start-at`), for what
// the command leaves out of --model and --effort: the one the owner sets in Settings.
export function cliAgent(home: string): AgentLaunch {
  return readAgentSetting(home, CLI_AGENT);
}

export function setCliAgent(home: string, agent: AgentLaunch): AgentLaunch {
  return writeAgentSetting(home, CLI_AGENT, agent);
}

const CLI_AGENT: AgentSetting = {
  model: 'CLI_AGENT_MODEL',
  effort: 'CLI_AGENT_EFFORT',
  fallback: { model: 'claude-opus-5-5', effort: 'xhigh' },
};
