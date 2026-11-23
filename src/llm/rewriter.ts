import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { BetaImageBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { z } from 'zod';
import { anthropicApiKey } from '../core/anthropic';
import type { DraftImage, TicketDraft, TicketRewrite, TicketRewriter } from '../core/rewrite';
import { PRIORITIES, TICKET_TYPES } from '../core/types';

const MODEL = 'claude-sonnet-5-5';
const TIMEOUT_MS = 30_000;

// Rewrites new tickets with Claude Sonnet, which also tells their type and priority. The key is read at each call, so it can be added or changed
// while the server runs; without one, tickets stay as typed. So does a ticket with nothing to read: files alone, none
// of them an image the model reads.
export function claudeRewriter(home: string): TicketRewriter {
  return async (draft) => {
    const apiKey = anthropicApiKey(home);
    const readable = draft.text || draft.images.length;
    return apiKey && readable ? rewrite(new Anthropic({ apiKey, timeout: TIMEOUT_MS }), draft) : null;
  };
}

async function rewrite(client: Anthropic, draft: TicketDraft): Promise<TicketRewrite | null> {
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 4000,
    system: SYSTEM,
    messages: [{ role: 'user', content: [...draft.images.map(imageBlock), { type: 'text', text: describe(draft) }] }],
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
  type: z.enum(TICKET_TYPES),
  priority: z.enum(PRIORITIES),
  slug: z.string(),
  tags: z.array(z.string()),
});

const SYSTEM = `You turn a line typed in a hurry into a ticket of a personal ticket manager. A coding agent picks \
the ticket up later, and the author reads it as their own words. Sometimes the line is a ticket a coding agent \
wrote: its first line was its title, the rest its description. Rewrite it the same way, keeping every detail \
of the description.

Return six fields:
- title: the expected outcome in ten words at most, without a final period or a "bug:" style prefix. \
It names the thing and what changes, the rest goes to the body.
- body: what the line says, reworded in clean markdown so it is quick to read: what is wanted, then every \
detail, constraint, doubt or example the line gives. No headings. It is about as long as the line, or shorter.
- type: "bug" when something that exists misbehaves, "feature" for something new or a change in how the app \
behaves, "idea" for a thought to explore that the author has not decided to do, "chore" for upkeep that \
changes nothing for the users of the app (cleanup, dependencies, tooling, docs). When the author chose the \
type, it comes with the line: return it unchanged.
- priority: how much the ticket matters, judged from the line alone. "urgent" when the app is unusable, data \
or money is being lost, or the author says it cannot wait. "high" when it hurts in everyday use or the author \
insists on it. "low" when it is cosmetic, minor, or for some day. "normal" for everything else, and whenever \
the line does not tell.
- slug: the ticket in two to five lowercase English words joined by hyphens. It ends the name of the git \
branch the work is done on, so it says what changes: chart-flicker-on-phones.
- tags: the tags of the app the line is plainly about, taken from the list that comes with the line, often \
none. A tag goes only when the line names its subject or leaves no doubt about it. You know little of the \
app: a missing tag costs nothing, a wrong one misleads, so in doubt return none. Without a list, an empty one.

Images the author pasted with the line come before it: a screenshot of an error, of a screen, of a message. \
They are part of what the author says, often the main part: "fix this" over an error means fix that error. \
Read them, and write into the title and the body what they show that the line relies on, as the author would \
have typed it: an error message word for word, the file, line or code it names, the screen and what is wrong \
on it. Only what is plainly visible, nothing you deduce from it. The images stay on the ticket: leave out what \
does not help understand it.

Sometimes the author pasted images without typing a word: they are the whole ticket. Say what they plainly show \
as the author would have, the problem or the change in the title, the rest in the body. When they do not tell \
what is wanted, a screen and nothing wrong on it, the title names what they show, and the body stays empty: do \
not guess a request.

The body is a faithful rewording, never an expansion. Everything in it comes from the line and its images: the \
agent takes each sentence as an instruction from the author, so a requirement, step, cause, check or piece of \
advice the author did not write or show would send it the wrong way. A doubt of the author stays a doubt. The \
app context is only there to help you understand the line: do not repeat it.

When the title already says everything the line and its images say, return an empty body. This is the usual \
case for a short line.

Ticket ids are the prefix of an app, a hyphen and a number: STOIC-12. The line is often dictated, and speech \
recognition does not write them: it drops the hyphen, spells the prefix as a word in any case ("stoic 12"), \
sometimes mishears it ("doc 126" for DOCK-126). So when a word that sounds like one of the prefixes that come \
with the line is followed by a number, ask yourself whether the author cited a ticket, and when the sentence \
reads as one, write the id in its exact form, prefix in capitals: STOIC-12. Mind false positives: a number that \
counts, measures, dates or versions something stays as written ("iOS 18", "3 tickets", "page 4"), and so does \
a word that is not close to a prefix. In doubt, keep the words as typed.

Write the title and the body in the language of the typed line. Without a line, in the language of the titles \
of the author's latest tickets that come with the images, else of the text in the images. Write the slug in \
English, always: when the line is in another language, translate it, never copy its words.`;

function describe(draft: TicketDraft): string {
  const type = draft.type ? `Ticket type, chosen by the author: ${draft.type}\n` : '';
  const tags = draft.tags.length ? `Tags to pick from: ${draft.tags.join(', ')}\n` : '';
  const prefixes = draft.apps.map((app) => `${app.prefix} (${app.name})`).join(', ');
  const ids = prefixes ? `Ticket id prefixes, by app: ${prefixes}\n` : '';
  return `App: ${draft.app.name}\n${type}${tags}${ids}${written(draft)}`;
}

// The line, or the language to write in when the author typed nothing.
function written(draft: TicketDraft): string {
  if (draft.text) {
    const line = draft.author === 'user' ? 'Typed line' : 'Line written by a coding agent';
    return `${line}:\n${draft.text}`;
  }
  const titles = draft.ownerTitles.map((title) => `- ${title}`).join('\n');
  const language = titles ? `\nTitles of the author's latest tickets, for the language:\n${titles}` : '';
  return `No line typed, only the images.${language}`;
}

function imageBlock(image: DraftImage): BetaImageBlockParam {
  const data = Buffer.from(image.data).toString('base64');
  return { type: 'image', source: { type: 'base64', media_type: image.type, data } };
}
