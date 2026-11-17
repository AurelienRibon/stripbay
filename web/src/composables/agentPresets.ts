import { onMounted, ref, type Ref } from 'vue';
import type { AgentLaunch } from '../../../src/core/types';
import { fetchAgentPresets } from '../lib/api';
import { attempt } from './toast';

// The setups the owner launches agents with most, shared by every agent card: one that shows up again (the
// ticket's agent gone) has them from its first frame, so it unfolds at its full height. Each card asks the
// server again as it mounts, to follow the launches made since.
const presets = ref<AgentLaunch[]>([]);

export function useAgentPresets(): Readonly<Ref<AgentLaunch[]>> {
  onMounted(async () => (presets.value = (await attempt(fetchAgentPresets)) ?? presets.value));
  return presets;
}
