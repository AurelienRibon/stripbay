import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import type { BranchNamer } from '../core/branch-name';
import { anthropicApiKey } from '../core/anthropic';
import type { Ticket } from '../core/types';

const MODEL = 'claude-haiku-5-5';
const TIMEOUT_MS = 10_000;

// Names the branch of a ticket in English with Claude Haiku, in a second: the launch of an agent waits for it.
// The key is read at each call; without one, the branch keeps the words of the title.
export function claudeBranchNamer(home: string): BranchNamer {
  return async (ticket) => {
    const apiKey = anthropicApiKey(home);
    return apiKey ? name(new Anthropic({ apiKey, timeout: TIMEOUT_MS }), ticket) : null;
  };
}

async function name(client: Anthropic, ticket: Pick<Ticket, 'title' | 'body'>): Promise<string | null> {
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 2000,
    system: SYSTEM,
    messages: [{ role: 'user', content: ticket.body ? `${ticket.title}\n\n${ticket.body}` : ticket.title }],
    output_config: { effort: 'low', format: betaZodOutputFormat(Slug) },
  });
  return response.parsed_output?.slug ?? null; // null when the model declined or was cut short
}

const Slug = z.object({ slug: z.string() });

const SYSTEM = `You name the git branch of a ticket. Return its slug: the ticket in two to five lowercase \
English words joined by hyphens, saying what changes: chart-flicker-on-phones. Always in English, whatever \
the language of the ticket: translate it, never copy its words.`;
