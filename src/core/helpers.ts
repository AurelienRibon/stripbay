import { readAgentSetting, writeAgentSetting, type AgentSetting } from './agent-setting';
import { RECOMMENDED_HELPERS, type Helper, type HelperSetups } from './helper-rules';
import type { AgentLaunch } from './types';

// The model and the effort of each helper (helper-rules.ts), as the owner set them in Settings. Read at each
// question: a change holds from the next one on.
export function helperSetup(home: string, helper: Helper): AgentLaunch {
  return readAgentSetting(home, settingOf(helper));
}

export function helperSetups(home: string): HelperSetups {
  return {
    rewrite: helperSetup(home, 'rewrite'),
    conclusion: helperSetup(home, 'conclusion'),
    explanation: helperSetup(home, 'explanation'),
    branch: helperSetup(home, 'branch'),
  };
}

export function setHelperSetup(home: string, helper: Helper, setup: AgentLaunch): HelperSetups {
  writeAgentSetting(home, settingOf(helper), setup);
  return helperSetups(home);
}

// HELPER_REWRITE_MODEL and HELPER_REWRITE_EFFORT, for the rewrite.
function settingOf(helper: Helper): AgentSetting {
  const name = `HELPER_${helper.toUpperCase()}`;
  return { model: `${name}_MODEL`, effort: `${name}_EFFORT`, fallback: RECOMMENDED_HELPERS[helper] };
}
