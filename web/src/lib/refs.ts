import type { StateCore, Token } from 'markdown-it';
import { EVENT_REF_SOURCE } from '../../../src/core/event-refs';

declare module 'markdown-it' {
  interface Env {
    refs?: RefSources;
  }
}

// What references in a text can point to.
export interface RefSources {
  ticketPrefixes: readonly string[]; // the apps' prefixes, current and former
  pullsUrl: string | null; // "https://github.com/<owner>/<repo>/pull": #12 links to its pull request 12
}

// A ticket or a pull request links to its page. An event (e2651) has none: it only tells more on hover.
export type Ref = { kind: 'ticket' | 'pr'; href: string } | { kind: 'event'; id: number };

export interface TextPiece {
  text: string;
  ref?: Ref;
}

// markdown-it core rule: ticket ids and pull request numbers in prose link to their page, event ids are marked.
// Only known prefixes count, so UTF-8 or SHA-256 stay text, and code or a link keeps what was typed.
export function refLinks(state: StateCore): void {
  const sources = state.env.refs;
  if (!sources) return;
  for (const token of state.tokens) {
    if (token.type === 'inline' && token.children) token.children = linkRefs(state, token.children, sources);
  }
}

// "See STOIC-12 and #4." gives "See ", STOIC-12 as a ticket, " and ", #4 as a pull request, ".". References glued
// to a word or a dash (a branch name such as STOIC-12-fix, an anchor such as page#4, 1e10) are not references.
export function splitRefs(text: string, sources: RefSources): TextPiece[] {
  const pieces: TextPiece[] = [];
  let last = 0;
  for (const match of text.matchAll(refPattern(sources))) {
    if (match.index > last) pieces.push({ text: text.slice(last, match.index) });
    pieces.push({ text: match[0], ref: refOf(match[0], sources) });
    last = match.index + match[0].length;
  }
  if (last < text.length) pieces.push({ text: text.slice(last) });
  return pieces;
}

function refPattern(sources: RefSources): RegExp {
  const kinds = [`(?<!#)${EVENT_REF_SOURCE}`]; // #e12 is a colour
  if (sources.ticketPrefixes.length) kinds.push(`(?:${sources.ticketPrefixes.join('|')})-\\d+`);
  if (sources.pullsUrl) kinds.push('(?<![#&])#\\d+');
  return new RegExp(`(?<![\\w-])(?:${kinds.join('|')})(?![\\w-])`, 'g');
}

function refOf(text: string, sources: RefSources): Ref {
  if (text.startsWith('#')) return { kind: 'pr', href: `${sources.pullsUrl}/${text.slice(1)}` };
  if (text.startsWith('e')) return { kind: 'event', id: Number(text.slice(1)) };
  return { kind: 'ticket', href: `/t/${text}` };
}

function linkRefs(state: StateCore, children: Token[], sources: RefSources): Token[] {
  const linked: Token[] = [];
  let linkDepth = 0;
  for (const child of children) {
    if (child.type === 'link_open') linkDepth++;
    if (child.type === 'link_close') linkDepth--;
    if (child.type !== 'text' || linkDepth > 0) linked.push(child);
    else linked.push(...splitRefs(child.content, sources).flatMap((piece) => pieceTokens(state, piece)));
  }
  return linked;
}

function pieceTokens(state: StateCore, piece: TextPiece): Token[] {
  const text = new state.Token('text', '', 0);
  text.content = piece.text;
  if (!piece.ref) return [text];
  if (piece.ref.kind === 'event')
    return [eventOpen(state, piece.ref.id), text, new state.Token('event_close', 'span', -1)];
  const open = new state.Token('link_open', 'a', 1);
  open.attrs = [
    ['href', piece.ref.href],
    ['class', `${piece.ref.kind}-ref`],
  ];
  return [open, text, new state.Token('link_close', 'a', -1)];
}

// Focusable, for the keyboard to reach its tooltip too.
function eventOpen(state: StateCore, id: number): Token {
  const open = new state.Token('event_open', 'span', 1);
  open.attrs = [
    ['class', 'event-ref'],
    ['data-event', String(id)],
    ['tabindex', '0'],
  ];
  return open;
}
