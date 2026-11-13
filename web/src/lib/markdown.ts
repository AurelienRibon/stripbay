import DOMPurify from 'dompurify';
import MarkdownIt, { type StateCore } from 'markdown-it';
import { injectNonBreakingSpaces } from './format';
import { ticketRefs } from './ticket-refs';

// Markdown written by agents and by the user: raw HTML is not parsed, and the output is sanitised.
const md = new MarkdownIt({ html: false, linkify: true, breaks: false });
md.core.ruler.after('inline', 'task-lists', taskLists);
md.core.ruler.push('ticket-refs', ticketRefs);
md.core.ruler.push('non-breaking-spaces', nonBreakingSpaces);

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node instanceof HTMLAnchorElement && /^https?:/i.test(node.getAttribute('href') ?? '')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

declare module 'markdown-it' {
  interface Env {
    interactive?: boolean;
  }
}

const TASK = /^\[([ xX])\]\s+/;

// Task checkboxes carry their source line in data-task-line; `interactive` leaves them clickable. Ticket ids with
// one of `ticketPrefixes` link to their page.
export function renderMarkdown(
  source: string,
  options: { interactive?: boolean; ticketPrefixes?: readonly string[] } = {},
): string {
  const html = md.render(source, options);
  return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
}

// Flips the task marker (`- [ ]` / `- [x]`) on a line of a markdown source, quoted or not.
export function toggleTask(source: string, line: number): string {
  const lines = source.split('\n');
  const target = lines[line];
  if (target === undefined) return source;
  lines[line] = target.replace(
    /^((?:\s*>)*\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/,
    (_, lead: string, mark: string) => `${lead}[${mark === ' ' ? 'x' : ' '}]`,
  );
  return lines.join('\n');
}

// `- [ ] text` list items become a checkbox and a `task` class on the <li>.
function taskLists(state: StateCore): void {
  const { tokens } = state;
  const interactive = state.env.interactive === true;
  for (let i = 2; i < tokens.length; i++) {
    const inline = tokens[i];
    const item = tokens[i - 2];
    if (inline?.type !== 'inline' || tokens[i - 1]?.type !== 'paragraph_open' || item?.type !== 'list_item_open') {
      continue;
    }
    const first = inline.children?.[0];
    const match = first?.type === 'text' ? TASK.exec(first.content) : null;
    if (!first || !match) continue;
    const checked = match[1] !== ' ';
    first.content = first.content.slice(match[0].length);
    const box = new state.Token('html_inline', '', 0);
    const line = item.map?.[0] ?? -1;
    box.content = `<input type="checkbox" data-task-line="${line}"${checked ? ' checked' : ''}${interactive ? '' : ' disabled'}>`;
    inline.children?.unshift(box);
    item.attrJoin('class', checked ? 'task checked' : 'task');
  }
}

// Prose only: code spans and blocks keep their plain spaces, to copy as typed.
function nonBreakingSpaces(state: StateCore): void {
  for (const token of state.tokens) {
    for (const child of token.children ?? []) {
      if (child.type === 'text') child.content = injectNonBreakingSpaces(child.content);
    }
  }
}
