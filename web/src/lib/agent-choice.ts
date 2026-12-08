import { AGENT_EFFORTS, AGENT_MODELS, type AgentLaunch } from '../../../src/core/types';

// The model and effort chosen last to launch an agent: the launchers start from it, on any ticket.

const STORAGE_KEY = 'stripbay-agent';
const DEFAULT: AgentLaunch = { model: 'claude-opus-5-5', effort: 'high' };

// The default when there is none, or when it names a model or an effort that is gone.
export function storedChoice(): AgentLaunch {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (typeof value !== 'object' || value === null) return { ...DEFAULT };
    const model = 'model' in value ? AGENT_MODELS.find((known) => known === value.model) : undefined;
    const effort = 'effort' in value ? AGENT_EFFORTS.find((known) => known === value.effort) : undefined;
    return { model: model ?? DEFAULT.model, effort: effort ?? DEFAULT.effort };
  } catch {
    return { ...DEFAULT };
  }
}

export function storeChoice(choice: AgentLaunch): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
}
