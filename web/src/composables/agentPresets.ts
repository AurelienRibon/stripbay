import type { AgentLaunch } from '../../../src/core/types';
import { fetchAgentPresets, updateAgentPresets } from '../lib/api';
import { useResource } from './resource';
import { attempt } from './toast';

// The setups one click away on the launcher, shared by every agent card and the Settings page that chooses them: a
// card that shows up again (the ticket's agent gone) has them from its first frame, so it unfolds at its full height.
export const agentPresets = useResource(fetchAgentPresets);

// Saves them all, then shows them everywhere. False when it failed, a toast says why.
export async function saveAgentPresets(presets: AgentLaunch[]): Promise<boolean> {
  const saved = await attempt(() => updateAgentPresets(presets));
  if (saved) await agentPresets.reload();
  return saved !== null;
}
