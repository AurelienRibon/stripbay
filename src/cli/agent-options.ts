import { StripbayError } from '../core/errors';
import { AGENT_EFFORTS, AGENT_MODELS, type AgentLaunch } from '../core/types';
import { parseEnum } from '../core/validate';

// --model and --effort, for the commands that start an agent on a ticket, now or at a set time.
export const AGENT_OPTIONS = { model: { type: 'string' }, effort: { type: 'string' } } as const;

export interface AgentValues {
  model?: string;
  effort?: string;
}

// The agent the options choose, `fallback` for what they leave out: the one set in Settings, or the one a schedule
// has already.
export function chosenAgent(values: AgentValues, fallback: AgentLaunch): AgentLaunch {
  return {
    model: values.model === undefined ? fallback.model : parseEnum(values.model, AGENT_MODELS, 'model'),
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
