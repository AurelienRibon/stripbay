import { readFileSync } from 'node:fs';
import { getApp } from './apps';
import { artifactPath, ticketArtifacts } from './artifacts';
import { slugify } from './branch-name';
import { DOCKET, USER } from './context';
import { nowIso, writeTx, type Store } from './db';
import { insertEvent, type EventInput } from './events';
import { tagChangeTitle, tagNames } from './tag-rules';
import { changeStatus, getTicket } from './tickets';
import type { App, Author, NewTicket, Priority, Ticket, TicketType } from './types';
import { parseStringList } from './validate';

// A new ticket, to turn into a proper one: most often a few words typed in a hurry in the quick add bar,
// sometimes a ticket an agent wrote with `docket add`.
export interface TicketDraft {
  text: string; // empty when the author pasted images alone, the ticket is what they show
  type: TicketType | null; // null when its creator left it on auto
  author: Author; // who wrote the text
  app: Pick<App, 'name'>;
  tags: string[]; // the app's tags the model may pick, none when its creator already chose some
  apps: Pick<App, 'name' | 'prefix'>[]; // every app, whose ticket ids the text may cite, dictated without their hyphen
  images: DraftImage[]; // pasted with the text, often what it is about: "fix this" over a screenshot of an error
  ownerTitles: string[]; // without text, the owner's latest titles: the language to write the ticket in
}

// An image of the ticket, in a format the model reads.
export interface DraftImage {
  type: ImageType;
  data: Uint8Array;
}

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

export interface TicketRewrite {
  title: string;
  body: string; // markdown, may be empty when the typed line already says it all
  type: TicketType;
  priority: Priority;
  slug: string; // English words naming it in its branch: chart-flicker-on-phones
  tags: string[]; // the obvious ones among the draft's, often none
}

// The settings the creator left on auto: the model picks them, the others keep the creator's choice.
export interface AutoFields {
  title: boolean; // nothing typed, only files: the model writes the ticket from its images
  type: boolean;
  priority: boolean;
}

// A new ticket the server has yet to rewrite.
export interface PendingRewrite {
  ticket: Ticket;
  auto: AutoFields;
}

// Asks a language model for the rewrite. Null when it has nothing better than what was typed.
export type TicketRewriter = (draft: TicketDraft) => Promise<TicketRewrite | null>;

const MAX_TITLE_LENGTH = 120;
const MAX_IMAGES = 20; // beyond, the API refuses large images
const MAX_IMAGE_BYTES = 3_750_000; // the API takes 5 MB per image, counted in base64
const AUTO_FIELDS = ['title', 'type', 'priority'] as const;
const OWNER_TITLES = 5;

// Every new ticket waits for its rewrite, whoever created it and however: the server rewrites what waits
// (server/rewrite.ts). Stored as the settings left on auto.
export function pendingRewriteOf(input: Pick<NewTicket, 'title' | 'type' | 'priority'>): string {
  const auto: AutoFields = {
    title: !input.title.trim(),
    type: input.type === undefined,
    priority: input.priority === undefined,
  };
  return JSON.stringify(AUTO_FIELDS.filter((field) => auto[field]));
}

// The tickets waiting for their rewrite, oldest first.
export function pendingRewrites(store: Store): PendingRewrite[] {
  const rows = store.db
    .query<{ id: string; pending_rewrite: string }, []>(
      'SELECT id, pending_rewrite FROM tickets WHERE pending_rewrite IS NOT NULL ORDER BY created_at, seq',
    )
    .all();
  return rows.map((row) => {
    const auto = parseStringList(row.pending_rewrite);
    return {
      ticket: getTicket(store, row.id),
      auto: { title: auto.includes('title'), type: auto.includes('type'), priority: auto.includes('priority') },
    };
  });
}

// The images of the ticket the model can read: the others stay out of the rewrite, still attached to the ticket.
export function draftImages(store: Store, ticketId: string): DraftImage[] {
  return ticketArtifacts(store, ticketId)
    .flatMap((artifact) => {
      const path = artifactPath(store.home, artifact);
      const type = IMAGE_TYPES.find((type) => type === artifact.mime);
      const fits = artifact.size !== null && artifact.size <= MAX_IMAGE_BYTES;
      return path && type && fits ? [{ type, data: readFileSync(path) }] : [];
    })
    .slice(0, MAX_IMAGES);
}

// The titles of the owner's latest tickets, rewritten: they are in the language the owner writes in.
export function ownerTitles(store: Store): string[] {
  return store.db
    .query<{ title: string }, [number]>(
      `SELECT title FROM tickets WHERE created_by = 'user' AND pending_rewrite IS NULL
       ORDER BY created_at DESC, seq DESC LIMIT ?`,
    )
    .all(OWNER_TITLES)
    .map((row) => row.title);
}

// The rewrite is over, applied or not: a failure leaves the ticket as written.
export function finishRewrite(store: Store, id: string): void {
  store.db.query('UPDATE tickets SET pending_rewrite = NULL WHERE id = ?').run(id);
}

// Replaces the typed line by the rewrite, sets the type and priority left on auto, and tags a ticket without tags.
// Each is left alone when the owner changed it (or deleted the ticket) while the model was thinking. Returns
// whether the ticket changed.
export function applyRewrite(store: Store, typed: Ticket, rewrite: TicketRewrite, auto: AutoFields): boolean {
  return writeTx(store, () => {
    const at = nowIso();
    keepSlug(store, typed, rewrite.slug);
    const reworded = reword(store, typed, rewrite, auto, at);
    const classified = classify(store, typed, rewrite, auto, at);
    const tagged = tag(store, typed, rewrite.tags, at);
    return reworded || classified || tagged;
  });
}

// The text as written: in the quick add bar, its first line became the title and the rest the description.
export function typedText(typed: Pick<Ticket, 'title' | 'body'>): string {
  return typed.body ? `${typed.title}\n${typed.body}` : typed.title;
}

// The English words of the branch, kept when the title stays as typed too. Left alone when the owner rewrote the
// ticket meanwhile: the words would name a text that is gone.
function keepSlug(store: Store, typed: Ticket, slug: string): void {
  store.db
    .query('UPDATE tickets SET slug = ? WHERE id = ? AND title = ? AND body = ?')
    .run(slugify(slug) || null, typed.id, typed.title, typed.body);
}

// The text as written stays in the timeline.
function reword(store: Store, typed: Ticket, rewrite: TicketRewrite, auto: AutoFields, at: string): boolean {
  const title = rewrite.title.trim();
  const body = rewrite.body.trim();
  if (!title || title.length > MAX_TITLE_LENGTH) return false;
  if (title === typed.title && !body) return false;
  const { changes } = store.db
    .query('UPDATE tickets SET title = ?, body = ? WHERE id = ? AND title = ? AND body = ?')
    .run(title, body, typed.id, typed.title, typed.body);
  if (!changes) return false;
  insertEvent(store, typed.id, rewordedEvent(typed, auto), typed.createdBy === 'user' ? USER : DOCKET, at);
  return true;
}

function rewordedEvent(typed: Ticket, auto: AutoFields): EventInput {
  if (auto.title) return { kind: 'system', title: WRITTEN_FROM_IMAGES };
  const title = typed.createdBy === 'user' ? REWRITTEN_TYPED : REWRITTEN_WRITTEN;
  return { kind: 'system', title, body: typedText(typed) };
}

function classify(store: Store, typed: Ticket, rewrite: TicketRewrite, auto: AutoFields, at: string): boolean {
  const typeSet = auto.type && setIfUntouched(store, typed, 'type', rewrite.type);
  const prioritySet = auto.priority && setIfUntouched(store, typed, 'priority', rewrite.priority);
  if (typeSet && rewrite.type === 'idea' && !typed.pendingAgent) shelveIdea(store, typed.id, at);
  return typeSet || prioritySet;
}

function setIfUntouched(store: Store, typed: Ticket, column: 'type' | 'priority', value: string): boolean {
  if (value === typed[column]) return false;
  const { changes } = store.db
    .query(`UPDATE tickets SET ${column} = ? WHERE id = ? AND ${column} = ?`)
    .run(value, typed.id, typed[column]);
  return changes > 0;
}

// Only the app's tags, on a ticket that still has none: a choice of its creator or the owner stands.
function tag(store: Store, typed: Ticket, tags: string[], at: string): boolean {
  if (typed.tags.length) return false;
  const allowed = new Set(getApp(store, typed.app).tags.map((tag) => tag.name));
  const picked = tagNames(tags).filter((name) => allowed.has(name));
  if (!picked.length) return false;
  const { changes } = store.db
    .query(`UPDATE tickets SET tags = ? WHERE id = ? AND tags = '[]'`)
    .run(JSON.stringify(picked), typed.id);
  if (!changes) return false;
  insertEvent(store, typed.id, { kind: 'system', title: tagChangeTitle([], picked), body: PICKED }, DOCKET, at);
  return true;
}

// An idea waits in the backlog, as when a ticket is created as one. Not one an agent is about to start on.
function shelveIdea(store: Store, id: string, at: string): void {
  const ticket = getTicket(store, id);
  if (ticket.status === 'todo') changeStatus(store, ticket, 'backlog', DOCKET, at);
}

// The UI appends "by you" to the first two.
const WRITTEN_FROM_IMAGES = 'Written by a language model from the images attached';
const REWRITTEN_TYPED = 'Rewritten by a language model from the line typed';
const REWRITTEN_WRITTEN = 'Rewritten by a language model from the text the agent wrote';
const PICKED = 'Picked by a language model from the ticket as written';
