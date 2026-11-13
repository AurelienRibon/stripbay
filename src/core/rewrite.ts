import { slugify } from './branch-name';
import { DOCKET, USER } from './context';
import { nowIso, writeTx, type Store } from './db';
import { insertEvent } from './events';
import { changeStatus, getTicket } from './tickets';
import type { App, Priority, Ticket, TicketType } from './types';

// What the quick add bar captured: a few words typed in a hurry, to turn into a proper ticket.
export interface TicketDraft {
  text: string;
  type: TicketType | null; // null when the bar left it on auto
  app: Pick<App, 'name' | 'description'>;
}

export interface TicketRewrite {
  title: string;
  body: string; // markdown, may be empty when the typed line already says it all
  type: TicketType;
  priority: Priority;
  slug: string; // English words naming it in its branch: chart-flicker-on-phones
}

// The settings the quick add bar left on auto: the model picks them, the others keep the owner's choice.
export interface AutoFields {
  type: boolean;
  priority: boolean;
}

// Asks a language model for the rewrite. Null when it has nothing better than what was typed.
export type TicketRewriter = (draft: TicketDraft) => Promise<TicketRewrite | null>;

const MAX_TITLE_LENGTH = 120;

// Replaces the typed line by the rewrite and sets the type and priority left on auto. Each is left alone
// when the owner changed it (or deleted the ticket) while the model was thinking. Returns whether
// the ticket changed.
export function applyRewrite(store: Store, typed: Ticket, rewrite: TicketRewrite, auto: AutoFields): boolean {
  return writeTx(store, () => {
    const at = nowIso();
    const reworded = reword(store, typed, rewrite, at);
    const classified = classify(store, typed, rewrite, auto, at);
    return reworded || classified;
  });
}

// What was typed in the quick add bar: its first line became the title, the rest the description.
export function typedText(typed: Pick<Ticket, 'title' | 'body'>): string {
  return typed.body ? `${typed.title}\n${typed.body}` : typed.title;
}

// The typed line stays in the timeline. The slug goes with the title it names: a ticket left as typed gets its
// branch name from the title.
function reword(store: Store, typed: Ticket, rewrite: TicketRewrite, at: string): boolean {
  const title = rewrite.title.trim();
  const body = rewrite.body.trim();
  if (!title || title.length > MAX_TITLE_LENGTH) return false;
  if (title === typed.title && !body) return false;
  const { changes } = store.db
    .query('UPDATE tickets SET title = ?, body = ?, slug = ? WHERE id = ? AND title = ? AND body = ?')
    .run(title, body, slugify(rewrite.slug) || null, typed.id, typed.title, typed.body);
  if (!changes) return false;
  insertEvent(store, typed.id, { kind: 'system', title: REWRITTEN, body: typedText(typed) }, USER, at);
  return true;
}

function classify(store: Store, typed: Ticket, rewrite: TicketRewrite, auto: AutoFields, at: string): boolean {
  const typeSet = auto.type && setIfUntouched(store, typed, 'type', rewrite.type);
  const prioritySet = auto.priority && setIfUntouched(store, typed, 'priority', rewrite.priority);
  if (typeSet && rewrite.type === 'idea') shelveIdea(store, typed.id, at);
  return typeSet || prioritySet;
}

function setIfUntouched(store: Store, typed: Ticket, column: 'type' | 'priority', value: string): boolean {
  if (value === typed[column]) return false;
  const { changes } = store.db
    .query(`UPDATE tickets SET ${column} = ? WHERE id = ? AND ${column} = ?`)
    .run(value, typed.id, typed[column]);
  return changes > 0;
}

// An idea waits in the backlog, as when a ticket is created as one.
function shelveIdea(store: Store, id: string, at: string): void {
  const ticket = getTicket(store, id);
  if (ticket.status === 'todo') changeStatus(store, ticket, 'backlog', DOCKET, at);
}

// The UI appends "by you" to it.
const REWRITTEN = 'Rewritten by a language model from the line typed';
