import { AGENT_MODEL_NAMES, AGENT_MODELS, type AgentModel } from './types';

// The family of a model, from its alias ("opus") or the id of one version ("claude-opus-5-6"). Undefined for a
// family Stripbay does not offer.
export function familyOf(model: string): AgentModel | undefined {
  return AGENT_MODELS.find((family) => model === family || model.startsWith(`claude-${family}-`));
}

// "Opus 5.6" for "claude-opus-5-6", whatever the version. An id that reads otherwise stays as it is, without its
// "claude-".
export function modelName(model: string): string {
  const family = familyOf(model);
  if (family === model) return AGENT_MODEL_NAMES[family];
  const version = VERSION.exec(model)?.[1];
  return family && version
    ? `${AGENT_MODEL_NAMES[family]} ${version.replace('-', '.')}`
    : model.replace(/^claude-/, '');
}

// "5-6" or "5", then the date some ids end with.
const VERSION = /^claude-[a-z]+-(\d+(?:-\d{1,2})?)(?:-\d{8})?$/;
