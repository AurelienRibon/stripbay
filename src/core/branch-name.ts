import type { Ticket } from './types';

const MAX_SLUG_LENGTH = 40;

// The branch, and worktree, of an agent launched on the ticket: its id then what it is about, so that it reads
// on GitHub (dock-40-readable-branch-names). The words come from the quick add rewrite, else from the title.
export function branchName(ticket: Pick<Ticket, 'id' | 'title' | 'slug'>): string {
  const id = ticket.id.toLowerCase();
  const words = ticket.slug ?? slugify(ticket.title);
  return words ? `${id}-${words}` : id;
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
