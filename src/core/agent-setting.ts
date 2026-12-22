import { join } from 'node:path';
import { familyOf } from './agent-models';
import { envFileValue, setEnvFileValue } from './config';
import { AGENT_EFFORTS, type AgentLaunch } from './types';

// An agent the owner chooses in Settings, kept in <home>/.env with the other settings: the names of its two
// lines there, and what runs until he chooses.
export interface AgentSetting {
  model: string;
  effort: string;
  fallback: AgentLaunch;
}

// A model kept as one version ("claude-opus-5-5") reads as its family. A model or an effort no longer offered falls
// back too.
export function readAgentSetting(home: string, setting: AgentSetting): AgentLaunch {
  const model = familyOf(envFileValue(envFile(home), setting.model) ?? '');
  const effort = AGENT_EFFORTS.find((known) => known === envFileValue(envFile(home), setting.effort));
  return { model: model ?? setting.fallback.model, effort: effort ?? setting.fallback.effort };
}

export function writeAgentSetting(home: string, setting: AgentSetting, agent: AgentLaunch): AgentLaunch {
  setEnvFileValue(envFile(home), setting.model, agent.model);
  setEnvFileValue(envFile(home), setting.effort, agent.effort);
  return readAgentSetting(home, setting);
}

function envFile(home: string): string {
  return join(home, '.env');
}
