import { StripbayError } from '../core/errors';
import { AGENT_EFFORTS, AGENT_MODEL_NAMES, AGENT_MODELS, type AgentLaunch, type AgentModel } from '../core/types';
import { parseEnum } from '../core/validate';

// --model and --effort, for the commands that start an agent on a ticket, now or at a set time.
export const AGENT_OPTIONS = { model: { type: 'string' }, effort: { type: 'string' } } as const;

// "opus" for Opus 5.5: the name a model goes by among the others, as the UI shows it.
export const MODEL_FAMILIES = AGENT_MODELS.map(familyOf);

export interface AgentValues {
  model?: string;
  effort?: string;
}

// The agent the options choose, `fallback` for what they leave out: the one set in Settings, or the one a schedule
// has already.
export function chosenAgent(values: AgentValues, fallback: AgentLaunch): AgentLaunch {
  return {
    model: values.model === undefined ? fallback.model : parseModel(values.model),
    effort: values.effort === undefined ? fallback.effort : parseEnum(values.effort, AGENT_EFFORTS, 'effort'),
  };
}

// --model and --effort choose the agent of a schedule: with no time to start it at, they would choose nothing.
export function checkAgentTimed(values: AgentValues, timed: boolean): void {
  if (timed || (values.model === undefined && values.effort === undefined)) return;
  throw new StripbayError(
    'invalid',
    '--model and --effort go with --start-at "<time>": to start the agent now, stripbay launch <id>',
  );
}

// A family ("opus"), or the API id.
function parseModel(value: string): AgentModel {
  const name = value.trim().toLowerCase();
  const found = AGENT_MODELS.find((model) => model === name || familyOf(model) === name);
  if (found) return found;
  throw new StripbayError('invalid', `Invalid model "${value}", expected one of: ${MODEL_FAMILIES.join(', ')}`);
}

function familyOf(model: AgentModel): string {
  return (AGENT_MODEL_NAMES[model].split(' ')[0] ?? model).toLowerCase();
}
