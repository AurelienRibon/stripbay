import { CanvasTexture, SRGBColorSpace } from 'three';
import type { OpeningTicket, TicketStatus } from './types';
import type { Line, LineKind, Session } from './sessions';

// What is drawn on a terminal and on a ticket.

const MONO = '"Geist Mono Variable", ui-monospace, monospace';
const SANS = '"Schibsted Grotesk Variable", system-ui, sans-serif';
export const FONTS = [`500 30px ${MONO}`, `700 30px ${MONO}`, `600 30px ${SANS}`, `700 30px ${SANS}`];

const TERMINAL = { width: 1024, height: 700, padding: 40, line: 43, font: 31 };
const TERMINAL_COLORS = { ground: '#0b1416', ink: '#dfe9e8', faint: '#71868a', spark: '#ff8a5c', alert: '#ffab3d' };
const LINE_COLORS: Record<LineKind, string> = {
  asked: '#8fa3a6',
  said: '#eef6f5',
  call: '#eef6f5',
  result: '#7c9195',
  added: '#6fe0a0',
  removed: '#ff8d85',
  error: '#ff6b61',
};
const MARKS: Record<LineKind, string> = {
  asked: '> ',
  said: '● ',
  call: '● ',
  result: '  ⎿ ',
  added: '    + ',
  removed: '    - ',
  error: '  ⎿ ',
};
const SPARKS = ['✻', '✽', '✶', '✢'];

const TICKET = { width: 1520, height: 512 };
export const STATUS_COLORS: Record<TicketStatus, string> = {
  review: '#6d3fd6',
  blocked: '#b45309',
  doing: '#0b7a50',
  todo: '#59696d',
};
const STATUS_GROUNDS: Record<TicketStatus, string> = {
  review: '#f1eaff',
  blocked: '#ffefd6',
  doing: '#e2f6ec',
  todo: '#ffffff',
};
const STATUS_NAMES: Record<TicketStatus, string> = {
  review: 'In review',
  blocked: 'Needs you',
  doing: 'Doing',
  todo: 'Todo',
};

type Context = OffscreenCanvasRenderingContext2D;

export interface Picture {
  context: Context;
  texture: CanvasTexture<OffscreenCanvas>;
}

export function terminalPicture(): Picture {
  return pictureOf(TERMINAL.width, TERMINAL.height);
}

export function ticketPicture(): Picture {
  return pictureOf(TICKET.width, TICKET.height);
}

export function drawTerminal({ context, texture }: Picture, session: Session, t: number): void {
  const { width, height, padding, line, font } = TERMINAL;
  const asks = session.asksAt !== null && t >= session.asksAt;
  context.fillStyle = TERMINAL_COLORS.ground;
  context.fillRect(0, 0, width, height);
  context.textBaseline = 'alphabetic';
  const foot = asks ? 5 : 2; // lines under what was printed
  const room = Math.floor((height - padding * 2) / line) - foot;
  const until = asks ? (session.asksAt ?? t) : t;
  const shown = session.lines.filter(({ at }) => at <= until).slice(-room);
  shown.forEach((printed, row) => drawLine(context, printed, padding + font + row * line));
  const y = padding + font + room * line + line * 0.7;
  if (asks) drawQuestion(context, session.question, y);
  else {
    const seconds = session.startedAgo + Math.floor(t);
    context.font = `500 ${font}px ${MONO}`;
    context.fillStyle = TERMINAL_COLORS.spark;
    const spark = SPARKS[Math.floor(t * 9 + session.startedAgo) % SPARKS.length];
    context.fillText(`${spark} Working…`, padding, y);
    context.fillStyle = TERMINAL_COLORS.faint;
    context.fillText(`(${Math.floor(seconds / 60)}m ${seconds % 60}s · esc to interrupt)`, padding + font * 6.6, y);
  }
  texture.needsUpdate = true;
}

export function drawTicket({ context, texture }: Picture, ticket: OpeningTicket): void {
  const { width, height } = TICKET;
  const color = STATUS_COLORS[ticket.status];
  context.fillStyle = STATUS_GROUNDS[ticket.status];
  context.fillRect(0, 0, width, height);
  context.fillStyle = color;
  context.fillRect(0, 0, 34, height);
  context.beginPath();
  context.arc(128, 104, 33, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = '#fff';
  context.lineWidth = 9;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.stroke(new Path2D('M113 105l10 10 19-21'));
  context.textBaseline = 'middle';
  context.font = `700 62px ${SANS}`;
  context.fillText(STATUS_NAMES[ticket.status], 184, 105);
  context.textAlign = 'right';
  context.font = `500 52px ${MONO}`;
  context.fillStyle = '#6b7b7e';
  context.fillText(ticket.id, width - 60, 105);
  context.fillStyle = ticket.color;
  context.beginPath();
  context.arc(width - 60 - context.measureText(ticket.id).width - 42, 104, 17, 0, Math.PI * 2);
  context.fill();
  context.textAlign = 'left';
  context.fillStyle = '#141b1d';
  context.font = `700 98px ${SANS}`;
  context.letterSpacing = '-2px';
  twoLines(context, ticket.title, width - 94 - 60).forEach((line, row) => context.fillText(line, 94, 250 + row * 112));
  context.letterSpacing = '0px';
  texture.needsUpdate = true;
}

function drawLine(context: Context, { kind, text }: Line, y: number): void {
  const { width, height, padding, line, font } = TERMINAL;
  if (kind === 'added' || kind === 'removed') {
    context.fillStyle = kind === 'added' ? '#123626' : '#3a1a1b';
    context.fillRect(padding + font * 2.2, y - font * 0.98, width - padding * 2 - font * 2.2, line);
  }
  if (y > height) return;
  context.fillStyle = kind === 'call' ? '#6fe0a0' : LINE_COLORS[kind];
  context.font = `${kind === 'call' ? 700 : 500} ${font}px ${MONO}`;
  context.fillText(MARKS[kind], padding, y);
  context.fillStyle = LINE_COLORS[kind];
  const x = padding + context.measureText(MARKS[kind]).width;
  context.fillText(fitted(context, text, width - padding - x), x, y);
}

function drawQuestion(context: Context, question: string, y: number): void {
  const { width, padding, line, font } = TERMINAL;
  context.strokeStyle = TERMINAL_COLORS.alert;
  context.fillStyle = '#2b1f0c';
  context.lineWidth = 4;
  context.beginPath();
  context.roundRect(padding - 14, y - font * 1.45, width - padding * 2 + 28, line * 4.35, 14);
  context.fill();
  context.stroke();
  context.font = `700 ${font}px ${MONO}`;
  context.fillStyle = TERMINAL_COLORS.alert;
  context.fillText(question, padding + 14, y + 4);
  context.fillStyle = TERMINAL_COLORS.ink;
  context.fillText('❯ 1. Yes', padding + 14, y + 4 + line * 1.25);
  context.font = `500 ${font}px ${MONO}`;
  context.fillStyle = TERMINAL_COLORS.faint;
  context.fillText('  2. No', padding + 14, y + 4 + line * 2.2);
}

function twoLines(context: Context, text: string, room: number): string[] {
  const words = text.split(' ');
  let first = words.shift() ?? '';
  while (words[0] && context.measureText(`${first} ${words[0]}`).width <= room) first += ` ${words.shift()}`;
  return words.length ? [first, fitted(context, words.join(' '), room)] : [first];
}

// Cut with an ellipsis where it is too long.
function fitted(context: Context, text: string, room: number): string {
  if (context.measureText(text).width <= room) return text;
  let kept = text;
  while (kept && context.measureText(`${kept.trimEnd()}…`).width > room) kept = kept.slice(0, -1);
  return `${kept.trimEnd()}…`;
}

function pictureOf(width: number, height: number): Picture {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas to draw on');
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 16;
  return { context, texture };
}
