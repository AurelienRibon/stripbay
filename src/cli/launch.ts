import { cliAgent } from '../core/cli-agent';
import { readCaller } from '../core/context';
import { openStore } from '../core/db';
import { StripbayError } from '../core/errors';
import type { LaunchCall } from '../core/launch';
import { getTicket } from '../core/tickets';
import { AGENT_MODEL_NAMES } from '../core/types';
import { AGENT_OPTIONS, chosenAgent } from './agent-options';
import { arg, expectPositionals, parseCommand } from './args';
import { uiUrl } from './format';
import { checkServerUp, postToServer } from './server-call';

// Making the worktree and naming the branch with the language model come first: several seconds.
const LAUNCH_TIMEOUT_MS = 120_000;

// stripbay launch <id> [--model <m>] [--effort <e>]
// The server starts an agent on the ticket now, as the owner would from its page: the one set in Settings for what
// the options leave out. A session that asks signs the launch on the ticket, the owner (or his chat) does otherwise.
export async function launch(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, AGENT_OPTIONS);
  expectPositionals('launch', positionals, 1, 1);
  const store = openStore();
  const { id } = getTicket(store, arg(positionals, 0));
  const agent = chosenAgent(values, cliAgent(store.home));
  const caller = readCaller();
  await checkServerUp('launches agents');
  const call: LaunchCall = caller.author === 'agent' ? { ...agent, by: caller } : agent;
  const error = await postToServer(`/api/tickets/${encodeURIComponent(id)}/agent`, call, LAUNCH_TIMEOUT_MS);
  if (error) throw new StripbayError('conflict', `No agent launched on ${id}: ${error}`);
  return `Agent launched on ${id}: ${AGENT_MODEL_NAMES[agent.model]} at ${agent.effort} effort ${uiUrl(`/t/${id}`)}`;
}
