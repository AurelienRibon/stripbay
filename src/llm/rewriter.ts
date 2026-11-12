import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { anthropicApiKey } from '../core/config';
import type { TicketDraft, TicketRewrite, TicketRewriter } from '../core/rewrite';

const MODEL = 'claude-haiku-5-5';
const TIMEOUT_MS = 30_000;

// Rewrites quick add tickets with Claude. The key is read at each call, so it can be added or changed
// while the server runs; without one, tickets stay as typed.
export function claudeRewriter(home: string): TicketRewriter {
  return async (draft) => {
    const apiKey = anthropicApiKey(home);
    return apiKey ? rewrite(new Anthropic({ apiKey, timeout: TIMEOUT_MS }), draft) : null;
  };
}

async function rewrite(client: Anthropic, draft: TicketDraft): Promise<TicketRewrite | null> {
  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 4000,
    system: SYSTEM,
    messages: [{ role: 'user', content: describe(draft) }],
    output_config: { effort: 'low', format: zodOutputFormat(Rewrite) },
  });
  return response.parsed_output; // null when the model declined or was cut short
}

const Rewrite = z.object({
  title: z.string(),
  body: z.string(),
});

const SYSTEM = `You turn a line typed in a hurry into a ticket of a personal ticket manager. The ticket is later \
picked up by a coding agent that knows nothing but what the ticket says, so it has to stand on its own.

Return two fields:
- title: the expected outcome as one short sentence, 70 characters at most, without a final period or a \
"bug:" style prefix.
- body: a markdown description that carries everything the line says, arranged so a fresh reader can act on \
it: what is wanted, where, and what done looks like when the line tells. A few sentences or bullets, no headings.

Write both in the language of the typed line. Use only what the line and the app context say: the author \
reads the result as their own words, so an invented cause, file, step or acceptance criterion would mislead \
the agent. Keep every detail, constraint and example of the line. When the line is already a good title and \
there is nothing to add, return it as the title with an empty body.`;

function describe(draft: TicketDraft): string {
  const app = draft.app.description ? `${draft.app.name} (${draft.app.description})` : draft.app.name;
  return `App: ${app}\nTicket type: ${draft.type}\nTyped line:\n${draft.text}`;
}
