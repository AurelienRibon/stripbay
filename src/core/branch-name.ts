import type { Store } from './db';
import { getTicket } from './tickets';
import type { Ticket } from './types';

const MAX_SLUG_LENGTH = 40;

// Asks a language model for a few English words naming the ticket, whatever its language. Null when it has none.
export type BranchNamer = (ticket: Pick<Ticket, 'title' | 'body'>) => Promise<string | null>;

// The branch, and worktree, of an agent launched on the ticket: its id then what it is about, so that it reads
// on GitHub (dock-40-readable-branch-names). The words come from the rewrite or the namer, else from the title.
export function branchName(ticket: Pick<Ticket, 'id' | 'title' | 'slug'>): string {
  const id = ticket.id.toLowerCase();
  const words = ticket.slug ?? slugify(ticket.title);
  return words ? `${id}-${words}` : id;
}

// Gives English words to a ticket that has none before an agent is launched on it: one made before the rewrite,
// or that the rewrite left as written. Without them, the branch takes the words of the title, in its language.
export async function nameBranch(store: Store, namer: BranchNamer, id: string): Promise<void> {
  const ticket = getTicket(store, id);
  if (ticket.slug) return;
  const slug = slugify((await namer(ticket)) ?? '');
  if (slug) store.db.query('UPDATE tickets SET slug = ? WHERE id = ? AND slug IS NULL').run(slug, id);
}

// Lowercase ASCII words joined by hyphens, as many whole ones as fit: safe for a git branch and a folder.
// Empty when the text has none (only emoji, another script).
export function slugify(text: string): string {
  const words = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let slug = '';
  for (const word of words) {
    const longer = slug ? `${slug}-${word}` : word;
    if (longer.length > MAX_SLUG_LENGTH) return slug || word.slice(0, MAX_SLUG_LENGTH);
    slug = longer;
  }
  return slug;
}
