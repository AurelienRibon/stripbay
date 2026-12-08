import type { Pin } from './types';

// Rules about pins that need no database: shared by the server and the web UI.

// What the pin is called on the page of its app: the name the owner gave it, else its own.
export function pinTitle(pin: Pick<Pin, 'title' | 'caption' | 'name'>): string {
  return pin.title ?? ownTitle(pin);
}

// The name it came with: the caption of its artifact, else its file name or link label.
export function ownTitle(pin: Pick<Pin, 'caption' | 'name'>): string {
  return pin.caption || pin.name;
}

// The name the owner gives the pin, as it is kept: null when he gives none, or its own name again.
export function givenTitle(pin: Pick<Pin, 'caption' | 'name'>, title: string): string | null {
  const given = title.replace(/\s+/g, ' ').trim();
  return given && given !== ownTitle(pin) ? given : null;
}
