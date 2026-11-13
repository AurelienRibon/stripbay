import type { StateCore, Token } from 'markdown-it';

declare module 'markdown-it' {
  interface Env {
    ticketPrefixes?: readonly string[]; // the apps' prefixes, current and former
  }
}

export interface TextPiece {
  text: string;
  ticketId?: string;
}

// markdown-it core rule: ticket ids in prose link to their page. Only known prefixes count, so UTF-8 or SHA-256
// stay text, and code or a link keeps what was typed.
export function ticketRefs(state: StateCore): void {
  const prefixes = state.env.ticketPrefixes ?? [];
  if (!prefixes.length) return;
  for (const token of state.tokens) {
    if (token.type === 'inline' && token.children) token.children = linkTicketIds(state, token.children, prefixes);
  }
}

// "See STOIC-12." gives "See ", STOIC-12 as a ticket, ".". Ids glued to a word or a dash (a branch name such as
// STOIC-12-fix) are not references.
export function splitTicketIds(text: string, prefixes: readonly string[]): TextPiece[] {
  const pattern = new RegExp(`(?<![\\w-])(?:${prefixes.join('|')})-\\d+(?![\\w-])`, 'g');
  const pieces: TextPiece[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) pieces.push({ text: text.slice(last, match.index) });
    pieces.push({ text: match[0], ticketId: match[0] });
    last = match.index + match[0].length;
  }
  if (last < text.length) pieces.push({ text: text.slice(last) });
  return pieces;
}

function linkTicketIds(state: StateCore, children: Token[], prefixes: readonly string[]): Token[] {
  const linked: Token[] = [];
  let linkDepth = 0;
  for (const child of children) {
    if (child.type === 'link_open') linkDepth++;
    if (child.type === 'link_close') linkDepth--;
    if (child.type !== 'text' || linkDepth > 0) linked.push(child);
    else linked.push(...splitTicketIds(child.content, prefixes).flatMap((piece) => pieceTokens(state, piece)));
  }
  return linked;
}

function pieceTokens(state: StateCore, piece: TextPiece): Token[] {
  const text = new state.Token('text', '', 0);
  text.content = piece.text;
  if (!piece.ticketId) return [text];
  const open = new state.Token('link_open', 'a', 1);
  open.attrs = [
    ['href', `/t/${piece.ticketId}`],
    ['class', 'ticket-ref'],
  ];
  return [open, text, new state.Token('link_close', 'a', -1)];
}
