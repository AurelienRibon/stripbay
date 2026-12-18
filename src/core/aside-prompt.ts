import type { AsideBrief, AsideExchange } from './asides';

// What the copy of a session is told with a side question (asides.ts), as its next message: the conversation of the
// session comes before it, whole. The rules are in the message itself: Claude Code sends a resumed conversation the
// system prompt it started with.
export function asidePrompt(brief: AsideBrief): string {
  const lead = brief.followUp ? 'The question, which follows up on the last answer above:' : 'The question:';
  return [rules(brief.ticketId), ...earlierSection(brief.earlier), lead, brief.question].join('\n\n');
}

function rules(ticketId: string): string {
  return `Side question from the owner of ${ticketId}, asked next to its timeline in Stripbay. You are a copy of the \
session that worked on this ticket, made to answer it: the session itself is not interrupted, is told nothing of \
this exchange, and goes on from where it was.

- Answer in one message, from what this conversation already holds. Call no tool: every call is refused here \
before it runs, so you cannot read, run, check or change anything, and no turn follows this one. So never announce \
an action ("let me check", "I will fix it"), and do not offer to look something up.
- Answer the question, nothing more: no summary of the work again, no report, nothing to journal or attach. A few \
lines are usually enough.
- When the question asks for a change, say in a few words what it would take: the owner tells the session itself \
when he wants it done.
- What the conversation does not tell, say so plainly rather than guess.
- A tool call shown above without its result was still running when the copy was made: it was not interrupted, and \
you do not know how it ended.
- Claude Code started you bare. What it reports around this message (instruction files no longer present, MCP \
servers disconnected, another permission mode, skills gone) is true of this copy only: nothing changed for the \
session. Do not mention it, and keep to the instructions this conversation was given, the way of writing included.
- Write in the language of the question, in markdown.`;
}

function earlierSection(earlier: AsideExchange[]): string[] {
  if (!earlier.length) return [];
  const head =
    'Asked on the side before on this ticket, with what a copy like you answered. The session saw none of it:';
  return [head, ...earlier.map(({ question, answer }) => `Question: ${question}\n\nAnswer: ${answer}`)];
}
