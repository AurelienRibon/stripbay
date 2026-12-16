import type { AgentEffort, AgentLaunch } from './types';

// The helpers: the short questions Stripbay asks a model by itself, beside the agents, each answered once and in a
// few seconds. The owner sets the model and the effort of each in Settings: what is recommended runs until then.

export const HELPERS = ['rewrite', 'conclusion', 'explanation', 'branch'] as const;
export type Helper = (typeof HELPERS)[number];

// A short answer needs no more: the efforts above cost much and outlast the time a helper is given.
export const HELPER_EFFORTS = ['low', 'medium', 'high'] as const satisfies readonly AgentEffort[];

export type HelperSetups = Record<Helper, AgentLaunch>;

// What each helper does best with, for what it costs. The conclusion reads a whole timeline, where a deploy or a
// file told once must not be missed: the other three read a few lines.
export const RECOMMENDED_HELPERS: HelperSetups = {
  rewrite: { model: 'claude-sonnet-5-5', effort: 'low' },
  conclusion: { model: 'claude-opus-5-5', effort: 'medium' },
  explanation: { model: 'claude-sonnet-5-5', effort: 'medium' },
  branch: { model: 'claude-haiku-5-5', effort: 'low' },
};
