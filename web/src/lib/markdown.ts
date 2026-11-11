import DOMPurify from 'dompurify';
import MarkdownIt, { type StateCore } from 'markdown-it';

// Markdown written by agents and by the user: raw HTML is not parsed, and the output is sanitised.
const md = new MarkdownIt({ html: false, linkify: true, breaks: false });
md.core.ruler.after('inline', 'task-lists', taskLists);

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node instanceof HTMLAnchorElement && /^https?:/i.test(node.getAttribute('href') ?? '')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

const TASK = /^\[([ xX])\]\s+/;

// Task checkboxes are numbered with data-task in source order; `interactive` leaves them clickable.
export function renderMarkdown(source: string, options: { interactive?: boolean } = {}): string {
  const html = md.render(source, { interactive: options.interactive ?? false });
  return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
}

// Flips the nth task marker (`- [ ]` / `- [x]`) of a markdown source.
export function toggleTask(source: string, index: number): string {
  let seen = -1;
  return source.replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/gm, (match, lead: string, mark: string) => {
    seen++;
    if (seen !== index) return match;
    return `${lead}[${mark === ' ' ? 'x' : ' '}]`;
  });
}

// `- [ ] text` list items become a checkbox and a `task` class on the <li>.
function taskLists(state: StateCore): void {
  const { tokens } = state;
  const interactive = state.env.interactive === true;
  let index = 0;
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
    box.content = `<input type="checkbox" data-task="${index++}"${checked ? ' checked' : ''}${interactive ? '' : ' disabled'}>`;
    inline.children?.unshift(box);
    item.attrJoin('class', checked ? 'task checked' : 'task');
  }
}
