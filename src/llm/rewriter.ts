import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { anthropicApiKey } from '../core/config';
import type { TicketDraft, TicketRewrite, TicketRewriter } from '../core/rewrite';

const MODEL = 'claude-sonnet-5-5';
const TIMEOUT_MS = 30_000;

// Rewrites quick add tickets with Claude Sonnet. The key is read at each call, so it can be added or changed
// while the server runs; without one, tickets stay as typed.
export function claudeRewriter(home: string): TicketRewriter {
  return async (draft) => {
    const apiKey = anthropicApiKey(home);
    return apiKey ? rewrite(new Anthropic({ apiKey, timeout: TIMEOUT_MS }), draft) : null;
  };
}

async function rewrite(client: Anthropic, draft: TicketDraft): Promise<TicketRewrite | null> {
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 4000,
    system: SYSTEM,
    messages: [{ role: 'user', content: describe(draft) }],
    output_config: { effort: 'low', format: betaZodOutputFormat(Rewrite) },
    // A ticket about security or model work can be declined by the safety classifiers: the API then
    // retries it on the previous Sonnet by itself.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  });
  return response.parsed_output; // null when the model declined or was cut short
}

const Rewrite = z.object({
  title: z.string(),
  body: z.string(),
});

const SYSTEM = `You turn a line typed in a hurry into a ticket of a personal ticket manager. A coding agent picks \
the ticket up later, and the author reads it as their own words.

Return two fields:
- title: the expected outcome in ten words at most, without a final period or a "bug:" style prefix. \
It names the thing and what changes, the rest goes to the body.
- body: what the line says, reworded in clean markdown so it is quick to read: what is wanted, then every \
detail, constraint, doubt or example the line gives. No headings. It is about as long as the line, or shorter.

The body is a faithful rewording, never an expansion. Everything in it comes from the line: the agent takes \
each sentence as an instruction from the author, so a requirement, step, cause, check or piece of advice the \
author did not write would send it the wrong way. A doubt of the author stays a doubt. The app context is \
only there to help you understand the line: do not repeat it.

When the title already says everything the line says, return an empty body. This is the usual case for a \
short line.

Write both fields in the language of the typed line.`;

function describe(draft: TicketDraft): string {
  const app = draft.app.description ? `${draft.app.name} (${draft.app.description})` : draft.app.name;
  return `App: ${app}\nTicket type: ${draft.type}\nTyped line:\n${draft.text}`;
}
