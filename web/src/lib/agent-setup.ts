import {
  AGENT_EFFORTS,
  AGENT_MODEL_NAMES,
  AGENT_MODELS,
  type AgentEffort,
  type AgentLaunch,
  type AgentModel,
} from '../../../src/core/types';
import { formatTokens } from './format';

// How the UI names a model and an effort, the same on the launcher and on the card of a running agent, and the
// size of the context of a running one.

export const EFFORT_LABELS: Record<AgentEffort, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'X-High',
  max: 'Max',
};

// The slider heats up with the effort: its track shows these in a row, up to the level chosen.
export const EFFORT_COLORS: Record<AgentEffort, string> = {
  low: 'var(--green)',
  medium: 'var(--teal)',
  high: 'var(--amber)',
  xhigh: 'var(--red)',
  max: 'var(--violet)',
};

// Each model has its hue (a color of tokens.css, with its class in tones.css), Fable the one that stands out most
// from Opus.
const MODEL_HUES: Record<AgentModel, string> = {
  'claude-haiku-5-5': 'green',
  'claude-sonnet-5-5': 'blue',
  'claude-opus-5-5': 'teal',
  'claude-fable-5-2': 'violet',
};

// "Opus 5.5" for a model the launcher offers, the API id without its "claude-" for any other.
export function modelName(model: string): string {
  const known = offeredModel(model);
  return known ? AGENT_MODEL_NAMES[known] : model.replace(/^claude-/, '');
}

export function modelTone(model: string): string {
  const known = offeredModel(model);
  return known ? `tone-${MODEL_HUES[known]}` : 'tone-neutral';
}

export function modelColor(model: AgentModel): string {
  return `var(--${MODEL_HUES[model]})`;
}

// "Opus" for Opus 5.5: the name a model goes by among the others offered.
export function modelFamily(model: AgentModel): string {
  return AGENT_MODEL_NAMES[model].split(' ')[0] ?? model;
}

// A level Claude Code may add later shows as it names it.
export function effortLabel(effort: string): string {
  const known = AGENT_EFFORTS.find((level) => level === effort);
  return known ? EFFORT_LABELS[known] : effort;
}

// The colors of the context, one per 100k tokens (tokens.css), the last one for 900k and beyond.
const CONTEXT_STEP = 100_000;
const CONTEXT_COLORS = 10;

// "52k context", the exact count in its tooltip. No share of a window: the transcript does not tell its size.
export function contextLabel(tokens: number): string {
  return `${formatTokens(tokens)} context`;
}

export function contextHint(tokens: number): string {
  return `${tokens.toLocaleString('en-US')} tokens in its context, as of its last answer`;
}

export function contextColor(tokens: number): string {
  return `var(--context-${Math.min(Math.floor(tokens / CONTEXT_STEP), CONTEXT_COLORS - 1)})`;
}

// Short enough for three in a row: the model family then the effort ("Opus High"), the full name in a tooltip.
export function setupLabel(setup: AgentLaunch): string {
  return `${modelFamily(setup.model)} ${EFFORT_LABELS[setup.effort]}`;
}

function offeredModel(model: string): AgentModel | undefined {
  return AGENT_MODELS.find((offered) => offered === model);
}
