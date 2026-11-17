import type { AgentLaunch } from '../../../src/core/types';
import { fetchAgentPresets, updateAgentPresets } from '../lib/api';
import { useResource } from './resource';
import { attempt } from './toast';

// The setups one click away on the launcher, shared by the launcher and the Settings page that chooses them.
export const agentPresets = useResource(fetchAgentPresets);

// Saves them all, then shows them everywhere. False when it failed, a toast says why.
export async function saveAgentPresets(presets: AgentLaunch[]): Promise<boolean> {
  const saved = await attempt(() => updateAgentPresets(presets));
  if (saved) await agentPresets.reload();
  return saved !== null;
}
