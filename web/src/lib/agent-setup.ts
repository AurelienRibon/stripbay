import {
  AGENT_EFFORTS,
  AGENT_MODEL_NAMES,
  AGENT_MODELS,
  type AgentEffort,
  type AgentLaunch,
  type AgentModel,
} from '../../../src/core/types';

// How the UI names a model and an effort, the same on the launcher and on the card of a running agent.

export const EFFORT_LABELS: Record<AgentEffort, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'X-High',
  max: 'Max',
};

// Each model has its hue (a class of tones.css), Fable the one that stands out most from Opus.
const MODEL_TONES: Record<AgentModel, string> = {
  'claude-haiku-5-5': 'tone-green',
  'claude-sonnet-5-5': 'tone-blue',
  'claude-opus-5-5': 'tone-teal',
  'claude-fable-5-2': 'tone-violet',
};

// "Opus 5.5" for a model the launcher offers, the API id without its "claude-" for any other.
export function modelName(model: string): string {
  const known = offeredModel(model);
  return known ? AGENT_MODEL_NAMES[known] : model.replace(/^claude-/, '');
}

export function modelTone(model: string): string {
  const known = offeredModel(model);
  return known ? MODEL_TONES[known] : 'tone-neutral';
}

// A level Claude Code may add later shows as it names it.
export function effortLabel(effort: string): string {
  const known = AGENT_EFFORTS.find((level) => level === effort);
  return known ? EFFORT_LABELS[known] : effort;
}

// Short enough for three in a row: the model family then the effort ("Opus High"), the full name in a tooltip.
export function setupLabel(setup: AgentLaunch): string {
  const [family] = AGENT_MODEL_NAMES[setup.model].split(' ');
  return `${family} ${EFFORT_LABELS[setup.effort]}`;
}

function offeredModel(model: string): AgentModel | undefined {
  return AGENT_MODELS.find((offered) => offered === model);
}
