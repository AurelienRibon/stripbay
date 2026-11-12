import { USER } from './context';
import { nowIso, writeTx, type Store } from './db';
import { insertEvent } from './events';
import type { App, Ticket, TicketType } from './types';

// What the quick add bar captured: a few words typed in a hurry, to turn into a proper ticket.
export interface TicketDraft {
  text: string;
  type: TicketType;
  app: Pick<App, 'name' | 'description'>;
}

export interface TicketRewrite {
  title: string;
  body: string; // markdown, may be empty when the typed line already says it all
}

// Asks a language model for the rewrite. Null when it has nothing better than what was typed.
export type TicketRewriter = (draft: TicketDraft) => Promise<TicketRewrite | null>;

const MAX_TITLE_LENGTH = 120;

// Replaces the typed line by the rewrite, unless the ticket changed (or went away) while the model
// was thinking. The typed line stays in the timeline. Returns whether the ticket was rewritten.
export function applyRewrite(store: Store, typed: Ticket, rewrite: TicketRewrite): boolean {
  const title = rewrite.title.trim();
  const body = rewrite.body.trim();
  if (!title || title.length > MAX_TITLE_LENGTH) return false;
  if (title === typed.title && !body) return false;
  return writeTx(store, () => {
    const at = nowIso();
    const { changes } = store.db
      .query('UPDATE tickets SET title = ?, body = ? WHERE id = ? AND title = ? AND body = ?')
      .run(title, body, typed.id, typed.title, typed.body);
    if (!changes) return false;
    insertEvent(store, typed.id, { kind: 'system', title: REWRITTEN, body: typedText(typed) }, USER, at);
    return true;
  });
}

// What was typed in the quick add bar: its first line became the title, the rest the description.
export function typedText(typed: Pick<Ticket, 'title' | 'body'>): string {
  return typed.body ? `${typed.title}\n${typed.body}` : typed.title;
}

// The UI appends "by you" to it.
const REWRITTEN = 'Rewritten by a language model from the line typed';
