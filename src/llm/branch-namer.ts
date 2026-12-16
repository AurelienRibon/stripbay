import { z } from 'zod';
import { askClaude } from '../claude/ask';
import type { BranchNamer } from '../core/branch-name';
import { helperSetup } from '../core/helpers';

const TIMEOUT_MS = 10_000;

// Names the branch of a ticket in English with the model set for it in Settings, Claude Haiku until then, on the
// owner's Claude login, in a few seconds: the launch of an agent waits for it.
export function claudeBranchNamer(home: string): BranchNamer {
  return async (ticket) => {
    const slug = await askClaude({
      ...helperSetup(home, 'branch'),
      system: SYSTEM,
      content: [{ type: 'text', text: ticket.body ? `${ticket.title}\n\n${ticket.body}` : ticket.title }],
      answer: Slug,
      timeoutMs: TIMEOUT_MS,
    });
    return slug?.slug ?? null;
  };
}

const Slug = z.object({ slug: z.string() });

const SYSTEM = `You name the git branch of a ticket. Return its slug: the ticket in two to five lowercase \
English words joined by hyphens, saying what changes: chart-flicker-on-phones. Always in English, whatever \
the language of the ticket: translate it, never copy its words.`;
