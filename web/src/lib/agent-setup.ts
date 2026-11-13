import { AGENT_EFFORTS, AGENT_MODEL_NAMES, AGENT_MODELS, type AgentEffort } from '../../../src/core/types';

// How the UI names a model and an effort, the same on the launcher and on the card of a running agent.

export const EFFORT_LABELS: Record<AgentEffort, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'X-High',
  max: 'Max',
};

// Effort heats up from green to violet: the launcher's slider and the agent cards share these.
export const EFFORT_COLORS: Record<AgentEffort, string> = {
  low: 'var(--green)',
  medium: 'var(--teal)',
  high: 'var(--amber)',
  xhigh: 'var(--red)',
  max: 'var(--violet)',
};

// "Opus 5.5" for a model the launcher offers, the API id without its "claude-" for any other.
export function modelName(model: string): string {
  const known = AGENT_MODELS.find((offered) => offered === model);
  return known ? AGENT_MODEL_NAMES[known] : model.replace(/^claude-/, '');
}

// How an effort reads on a card. A level Claude Code may add later shows as it names it, uncolored.
export function effortLook(effort: string): { label: string; color: string } {
  const known = AGENT_EFFORTS.find((level) => level === effort);
  return known ? { label: EFFORT_LABELS[known], color: EFFORT_COLORS[known] } : { label: effort, color: 'inherit' };
}
